import { StyleSheet, View } from 'react-native';

import { AppButton, AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';

import type {
  TenantDirectoryItem,
  TenantStayAvailabilityStatus,
  TenantStayStatus,
} from '../types';

export interface TenantStayStatusBannerProps {
  stayStatus: TenantStayAvailabilityStatus;
  stayError: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function TenantStayStatusBanner({
  stayStatus,
  stayError,
  onRetry,
  isRetrying = false,
}: TenantStayStatusBannerProps) {
  const { colors } = useTheme();

  if (stayStatus === 'ready') {
    return null;
  }

  const isLoading = stayStatus === 'loading';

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
          {isLoading ? 'Checking stay status...' : 'Stay status unavailable'}
        </AppText>
        <AppText variant="caption" color="textSecondary">
          {isLoading
            ? 'Loading active resident stay allocations.'
            : stayError ||
              'Stay history could not be verified right now. Archive checks are paused until stay status is confirmed.'}
        </AppText>
        {!isLoading && onRetry ? (
          <View style={styles.bannerAction}>
            <AppButton
              label="Retry Stay Status"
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

export interface TenantActionErrorBannerProps {
  message: string | null;
  onDismiss?: () => void;
}

export function TenantActionErrorBanner({
  message,
  onDismiss,
}: TenantActionErrorBannerProps) {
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

export function getTenantStayBadgeConfig(item: TenantDirectoryItem): {
  label: string;
  tone: SemanticTone;
} {
  if (item.stayStatus === 'unavailable') {
    return { label: 'Stay Unverified', tone: 'warning' };
  }
  if (item.stayStatus === 'loading') {
    return { label: 'Checking Stay', tone: 'info' };
  }
  if (item.activeStay) {
    const loc = item.activeStay.location;
    if (loc) {
      return {
        label: `Stay · Rm ${loc.roomLabel} · ${loc.bedLabel}`,
        tone: 'success',
      };
    }
    return { label: 'Active Stay', tone: 'success' };
  }
  return { label: 'No Active Stay', tone: 'neutral' };
}

export function getStayRecordStatusBadgeConfig(status: TenantStayStatus): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case 'active':
      return { label: 'Active Stay', tone: 'success' };
    case 'transferred':
      return { label: 'Transferred', tone: 'info' };
    case 'vacated':
      return { label: 'Vacated', tone: 'neutral' };
  }
}

const styles = StyleSheet.create({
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
