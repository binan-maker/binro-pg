import { StyleSheet, View } from 'react-native';

import { AppButton, AppIcon, AppText, StatusBadge, SurfaceCard } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type { OccupancyAvailabilityStatus } from '../types';

export interface MetricTileItem {
  label: string;
  value: string;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'muted';
}

export interface StructureMetricsCardProps {
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  badgeTone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
  metrics: MetricTileItem[];
  footerNote?: string;
}

export function StructureMetricsCard({
  title,
  subtitle,
  badgeLabel,
  badgeTone = 'neutral',
  metrics,
  footerNote,
}: StructureMetricsCardProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <AppText variant="subheading" color="textPrimary">
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" color="textSecondary">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {badgeLabel ? <StatusBadge label={badgeLabel} tone={badgeTone} /> : null}
      </View>

      <View style={styles.metricsGrid}>
        {metrics.map((item) => {
          const tileColors =
            item.tone === 'primary'
              ? { bg: colors.primarySurface, border: colors.primaryBorder, valueColor: 'primary' as const }
              : item.tone === 'success'
                ? { bg: colors.successSurface, border: colors.successBorder, valueColor: 'success' as const }
                : item.tone === 'warning'
                  ? { bg: colors.warningSurface, border: colors.warningBorder, valueColor: 'warning' as const }
                  : item.tone === 'muted'
                    ? { bg: colors.surfaceSubtle, border: colors.border, valueColor: 'textSecondary' as const }
                    : { bg: colors.surfaceSubtle, border: colors.border, valueColor: 'textPrimary' as const };

          return (
            <View
              key={item.label}
              style={[
                styles.metricTile,
                {
                  backgroundColor: tileColors.bg,
                  borderColor: tileColors.border,
                  minWidth: layout.isSmallPhone ? '45%' : 96,
                },
              ]}>
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {item.label}
              </AppText>
              <AppText
                variant="heading"
                color={tileColors.valueColor}
                tabularNums
                numberOfLines={1}>
                {item.value}
              </AppText>
            </View>
          );
        })}
      </View>

      {footerNote ? (
        <AppText variant="caption" color="textSecondary">
          {footerNote}
        </AppText>
      ) : null}
    </SurfaceCard>
  );
}

export interface OccupancyBannerProps {
  occupancyStatus: OccupancyAvailabilityStatus;
  occupancyError: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function OccupancyStatusBanner({
  occupancyStatus,
  occupancyError,
  onRetry,
  isRetrying = false,
}: OccupancyBannerProps) {
  const { colors } = useTheme();

  if (occupancyStatus === 'ready') {
    return null;
  }

  const isLoading = occupancyStatus === 'loading';

  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: isLoading ? colors.infoSurface : colors.warningSurface,
          borderColor: isLoading ? colors.infoBorder : colors.warningBorder,
        },
      ]}>
      <AppIcon
        name={isLoading ? 'info' : 'warning'}
        size="sm"
        color={isLoading ? colors.info : colors.warning}
      />
      <View style={styles.bannerBody}>
        <AppText variant="label" color={isLoading ? 'info' : 'warning'}>
          {isLoading ? 'Checking occupancy...' : 'Occupancy status unavailable'}
        </AppText>
        <AppText variant="caption" color="textSecondary">
          {isLoading
            ? 'Loading active resident stays to confirm bed availability.'
            : occupancyError ||
              'Active stay occupancy could not be verified. Occupied and available counts are withheld so beds are not mistakenly shown as empty.'}
        </AppText>
        {!isLoading && onRetry ? (
          <View style={styles.bannerAction}>
            <AppButton
              label="Retry Occupancy"
              variant="outline"
              size="sm"
              leadingIcon="refresh"
              loading={isRetrying}
              onPress={onRetry}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export interface ActionErrorBannerProps {
  message: string | null;
  onDismiss?: () => void;
}

export function ActionErrorBanner({ message, onDismiss }: ActionErrorBannerProps) {
  const { colors } = useTheme();
  if (!message) {
    return null;
  }

  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: colors.errorSurface,
          borderColor: colors.errorBorder,
        },
      ]}>
      <AppIcon name="error" size="sm" color={colors.error} />
      <View style={styles.bannerBody}>
        <AppText variant="caption" color="error">
          {message}
        </AppText>
      </View>
      {onDismiss ? (
        <AppButton
          label="Dismiss"
          variant="ghost"
          size="sm"
          onPress={onDismiss}
        />
      ) : null}
    </View>
  );
}

export function formatOccupancyCount(
  count: number | null,
  occupancyStatus: OccupancyAvailabilityStatus
): string {
  if (occupancyStatus !== 'ready' || count === null) {
    return '—';
  }
  return String(count);
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  metricTile: {
    flexGrow: 1,
    flexBasis: '29%',
    minWidth: 96,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xxs,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerBody: {
    flex: 1,
    gap: Spacing.xs,
  },
  bannerAction: {
    alignSelf: 'flex-start',
    marginTop: Spacing.xs,
  },
});
