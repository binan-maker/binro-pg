import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { useAuth } from '@/features/auth';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { useReports } from '../reports-context-core';
import { shareOrDownloadReportCsv } from '../share';
import type {
  ReportCsvBuildOutcome,
  ReportShareOutcome,
} from '../types';

export function useReportScreenData() {
  const { isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const { status: accessStatus, activeProperty } = useAccess();
  const permissions = usePermissions();
  const reports = useReports();
  const {
    propertyId: loadedPropertyId,
    loadStatus,
    isRefreshing,
    loadReports,
    refreshReports,
  } = reports;

  const hasAccess = Boolean(
    !isAuthLoading &&
      isAuthenticated &&
      activeProperty &&
      activeProperty.status === 'active' &&
      permissions.hasPropertyAccess &&
      permissions.canViewReports
  );
  const activePropertyId = hasAccess && activeProperty ? activeProperty.id : null;

  const wasBlurredRef = useRef(false);
  const stateRef = useRef({
    loadedPropertyId,
    loadStatus,
    isRefreshing,
  });

  useEffect(() => {
    stateRef.current = {
      loadedPropertyId,
      loadStatus,
      isRefreshing,
    };
  }, [loadedPropertyId, loadStatus, isRefreshing]);

  useEffect(() => {
    wasBlurredRef.current = false;
    if (!activePropertyId) {
      return;
    }
    void loadReports();
  }, [activePropertyId, loadReports]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && activePropertyId) {
        wasBlurredRef.current = false;
        const current = stateRef.current;
        if (
          current.loadedPropertyId === activePropertyId &&
          current.loadStatus === 'ready' &&
          !current.isRefreshing
        ) {
          void refreshReports();
        }
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [activePropertyId, refreshReports])
  );

  return {
    isAuthLoading,
    isAuthenticated,
    accessStatus,
    activeProperty,
    permissions,
    hasAccess,
    activePropertyId,
    reports,
  };
}

export function ReportGuardShell({
  title,
  isResolving,
}: {
  title: string;
  isResolving: boolean;
}) {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title={title}
          subtitle="Operational access check"
          showBack
        />
      }>
      {isResolving ? (
        <LoadingState
          title="Verifying access..."
          description="Confirming active property membership before loading report data."
        />
      ) : (
        <EmptyState
          icon="lock"
          title="Active Property Access Required"
          description="Select an active PG property with owner or warden permissions to inspect operational reports."
        />
      )}
    </ScreenContainer>
  );
}

export function ReportTruncationWarning({
  truncatedEntities,
}: {
  truncatedEntities: readonly string[];
}) {
  const { colors } = useTheme();
  return (
    <SurfaceCard
      style={{
        ...styles.bannerCard,
        backgroundColor: colors.warningSurface,
        borderColor: colors.warningBorder,
      }}>
      <View style={styles.bannerRow}>
        <AppIcon name="warning" size="sm" color={colors.warning} />
        <View style={styles.flex}>
          <AppText variant="label" color="warning">
            Incomplete Data Warning — Export Disabled
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Records reached the safety cap
            {truncatedEntities.length > 0
              ? ` (${truncatedEntities.join(', ')})`
              : ''}
            . Totals may be partial, so CSV export is disabled to avoid exporting
            incomplete data.
          </AppText>
        </View>
      </View>
    </SurfaceCard>
  );
}

export function ReportInlineRefreshError({
  message,
  isRefreshing,
  onRetry,
}: {
  message: string;
  isRefreshing: boolean;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  return (
    <SurfaceCard
      style={{
        ...styles.bannerCard,
        backgroundColor: colors.errorSurface,
        borderColor: colors.errorBorder,
      }}>
      <View style={styles.bannerRow}>
        <AppIcon name="error" size="sm" color={colors.error} />
        <AppText variant="caption" color="error" style={styles.flex}>
          {message}
        </AppText>
      </View>
      <View style={styles.inlineRight}>
        <AppButton
          label="Retry Refresh"
          size="sm"
          variant="outline"
          loading={isRefreshing}
          onPress={onRetry}
        />
      </View>
    </SurfaceCard>
  );
}

export function ReportFilterChipRow<T extends string>({
  label,
  options,
  selectedValue,
  onSelect,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  selectedValue: T;
  onSelect: (value: T) => void;
}) {
  const { colors } = useTheme();

  return (
    <View style={styles.filterGroup}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <View style={styles.chipWrap}>
        {options.map((option) => {
          const isSelected = option.value === selectedValue;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => onSelect(option.value)}
              style={[
                styles.chip,
                {
                  backgroundColor: isSelected
                    ? colors.primarySurface
                    : colors.surfaceSubtle,
                  borderColor: isSelected ? colors.primary : colors.border,
                },
              ]}>
              <AppText
                variant="caption"
                color={isSelected ? 'primary' : 'textSecondary'}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ReportDateRangeInputs({
  startLabel = 'From Date (YYYY-MM-DD)',
  endLabel = 'To Date (YYYY-MM-DD)',
  startDate,
  endDate,
  onChangeStartDate,
  onChangeEndDate,
  errorText,
}: {
  startLabel?: string;
  endLabel?: string;
  startDate: string;
  endDate: string;
  onChangeStartDate: (val: string) => void;
  onChangeEndDate: (val: string) => void;
  errorText?: string | null;
}) {
  const layout = useResponsiveLayout();
  return (
    <View style={styles.filterGroup}>
      <View
        style={[
          styles.dateRow,
          layout.isSmallPhone && styles.dateRowStacked,
        ]}>
        <View style={!layout.isSmallPhone ? styles.dateCol : undefined}>
          <AppInput
            label={startLabel}
            value={startDate}
            onChangeText={onChangeStartDate}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={!layout.isSmallPhone ? styles.dateCol : undefined}>
          <AppInput
            label={endLabel}
            value={endDate}
            onChangeText={onChangeEndDate}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>
      {errorText ? (
        <AppText variant="caption" color="error">
          {errorText}
        </AppText>
      ) : null}
    </View>
  );
}

export function ReportExportActionBar({
  buildCsv,
  isTruncated,
  disabledReason,
}: {
  buildCsv: () => ReportCsvBuildOutcome;
  isTruncated: boolean;
  disabledReason?: string | null;
}) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const [isExporting, setIsExporting] = useState(false);
  const [shareOutcome, setShareOutcome] = useState<ReportShareOutcome | null>(
    null
  );
  const [previewCsv, setPreviewCsv] = useState<{
    fileName: string;
    csvContent: string;
  } | null>(null);

  const handleShareCsv = async () => {
    if (isExporting) {
      return;
    }
    setIsExporting(true);
    try {
      const outcome = buildCsv();
      if (outcome.ok) {
        setPreviewCsv({
          fileName: outcome.fileName,
          csvContent: outcome.csvContent,
        });
      }
      const shareResult = await shareOrDownloadReportCsv({ outcome });
      setShareOutcome(shareResult);
    } finally {
      setIsExporting(false);
    }
  };

  const handleTogglePreview = () => {
    if (previewCsv) {
      setPreviewCsv(null);
      return;
    }
    const outcome = buildCsv();
    if (!outcome.ok) {
      setShareOutcome({
        ok: false,
        status: 'blocked',
        message: outcome.message,
      });
      return;
    }
    setPreviewCsv({
      fileName: outcome.fileName,
      csvContent: outcome.csvContent,
    });
  };

  const isBlocked = isTruncated || Boolean(disabledReason);

  return (
    <SurfaceCard style={styles.exportCard}>
      <View style={styles.exportHeader}>
        <View style={styles.flex}>
          <AppText variant="label" color="textPrimary">
            Export & Share Filtered CSV
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Exports match your currently filtered view in UTF-8 CSV format.
          </AppText>
        </View>
        <StatusBadge
          label={isBlocked ? 'Blocked' : 'UTF-8 CSV'}
          tone={isBlocked ? 'warning' : 'info'}
        />
      </View>

      {disabledReason ? (
        <AppText variant="caption" color="error">
          {disabledReason}
        </AppText>
      ) : null}

      <View
        style={[
          styles.exportButtonsRow,
          layout.isSmallPhone && styles.exportButtonsStacked,
        ]}>
        <View style={!layout.isSmallPhone ? styles.flex : undefined}>
          <AppButton
            label="Share / Export CSV"
            variant="primary"
            size="sm"
            leadingIcon="share"
            loading={isExporting}
            disabled={isBlocked}
            fullWidth
            onPress={() => {
              void handleShareCsv();
            }}
          />
        </View>
        <AppButton
          label={previewCsv ? 'Hide Preview' : 'Preview CSV'}
          variant="outline"
          size="sm"
          fullWidth={layout.isSmallPhone}
          disabled={isBlocked}
          onPress={handleTogglePreview}
        />
      </View>

      {shareOutcome ? (
        <View
          style={[
            styles.outcomeBox,
            {
              backgroundColor: shareOutcome.ok
                ? colors.successSurface
                : shareOutcome.status === 'dismissed'
                  ? colors.infoSurface
                  : colors.warningSurface,
              borderColor: shareOutcome.ok
                ? colors.successBorder
                : shareOutcome.status === 'dismissed'
                  ? colors.infoBorder
                  : colors.warningBorder,
            },
          ]}>
          <AppText
            variant="caption"
            color={
              shareOutcome.ok
                ? 'success'
                : shareOutcome.status === 'dismissed'
                  ? 'info'
                  : 'warning'
            }>
            {shareOutcome.message}
          </AppText>
        </View>
      ) : null}

      {previewCsv ? (
        <View
          style={[
            styles.previewBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}>
          <AppText variant="caption" color="textMuted">
            {previewCsv.fileName}
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <AppText variant="caption" color="textPrimary" selectable>
              {previewCsv.csvContent}
            </AppText>
          </ScrollView>
        </View>
      ) : null}
    </SurfaceCard>
  );
}

export function ReportSummaryMetric({
  label,
  value,
  sublabel,
  tone = 'textPrimary',
}: {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'textPrimary' | 'primary' | 'success' | 'warning' | 'error';
}) {
  const layout = useResponsiveLayout();
  return (
    <View
      style={[
        styles.metricItem,
        { minWidth: layout.isSmallPhone ? '45%' : 130 },
      ]}>
      <AppText variant="caption" color="textMuted">
        {label}
      </AppText>
      <AppText variant="heading" color={tone} tabularNums>
        {value}
      </AppText>
      {sublabel ? (
        <AppText variant="caption" color="textSecondary">
          {sublabel}
        </AppText>
      ) : null}
    </View>
  );
}

export function ReportBlockingError({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <ErrorState
      title={title}
      message={message}
      retryLabel="Retry"
      onRetry={onRetry}
    />
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  bannerCard: {
    gap: Spacing.sm,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  inlineRight: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  filterGroup: {
    gap: Spacing.xs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  dateRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  dateRowStacked: {
    flexDirection: 'column',
  },
  dateCol: {
    flex: 1,
  },
  exportCard: {
    gap: Spacing.sm,
  },
  exportHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  exportButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  exportButtonsStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  outcomeBox: {
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  previewBox: {
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
    maxHeight: 220,
  },
  metricItem: {
    flex: 1,
    minWidth: 130,
    gap: Spacing.xxs,
  },
});
