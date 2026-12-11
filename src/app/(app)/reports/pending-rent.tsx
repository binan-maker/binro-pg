import { useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppInput,
  AppText,
  EmptyState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import {
  buildPendingRentCsv,
  buildPendingRentReport,
  type PendingRentStatusFilter,
} from '@/features/reports';
import {
  ReportBlockingError,
  ReportDateRangeInputs,
  ReportExportActionBar,
  ReportFilterChipRow,
  ReportGuardShell,
  ReportInlineRefreshError,
  ReportSummaryMetric,
  ReportTruncationWarning,
  useReportScreenData,
} from '@/features/reports/components/ReportCommon';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian, formatPaiseInr } from '@/utils/format';

const STATUS_FILTER_OPTIONS: readonly {
  value: PendingRentStatusFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Pending' },
  { value: 'overdue', label: 'Overdue Only' },
  { value: 'upcoming', label: 'Upcoming (Due Today+)' },
];

export default function PendingRentReportScreen() {
  const { colors } = useTheme();
  const {
    isAuthLoading,
    accessStatus,
    activeProperty,
    permissions,
    hasAccess,
    activePropertyId,
    reports,
  } = useReportScreenData();

  const [statusFilter, setStatusFilter] = useState<PendingRentStatusFilter>('all');
  const [buildingId, setBuildingId] = useState<string>('all');
  const [floorId, setFloorId] = useState<string>('all');
  const [dueStartDate, setDueStartDate] = useState<string>('');
  const [dueEndDate, setDueEndDate] = useState<string>('');
  const [tenantQuery, setTenantQuery] = useState<string>('');

  const dataset =
    activePropertyId && reports.propertyId === activePropertyId
      ? reports.dataset
      : null;

  const todayIst = reports.todayIst ?? getTodayIndianIsoDate();

  const buildingOptions = useMemo(() => {
    if (!dataset) return [{ value: 'all', label: 'All Buildings' }];
    return [
      { value: 'all', label: 'All Buildings' },
      ...dataset.buildings.map((b) => ({ value: b.id, label: b.name })),
    ];
  }, [dataset]);

  const effectiveBuildingId =
    buildingId !== 'all' &&
    dataset?.buildings.some((b) => b.id === buildingId)
      ? buildingId
      : 'all';

  const floorOptions = useMemo(() => {
    if (!dataset) return [{ value: 'all', label: 'All Floors' }];
    const scopedFloors =
      effectiveBuildingId !== 'all'
        ? dataset.floors.filter((f) => f.buildingId === effectiveBuildingId)
        : dataset.floors;
    return [
      { value: 'all', label: 'All Floors' },
      ...scopedFloors.map((f) => ({ value: f.id, label: f.floorLabel })),
    ];
  }, [dataset, effectiveBuildingId]);

  const effectiveFloorId =
    floorId !== 'all' && floorOptions.some((f) => f.value === floorId)
      ? floorId
      : 'all';

  const reportBuild = useMemo(() => {
    if (!dataset) {
      return null;
    }
    return buildPendingRentReport({
      dataset,
      todayIst,
      filter: {
        status: statusFilter,
        dueStartDate: dueStartDate || null,
        dueEndDate: dueEndDate || null,
        buildingId:
          effectiveBuildingId !== 'all' ? effectiveBuildingId : null,
        floorId: effectiveFloorId !== 'all' ? effectiveFloorId : null,
        tenantQuery,
      },
    });
  }, [
    dataset,
    todayIst,
    statusFilter,
    dueStartDate,
    dueEndDate,
    effectiveBuildingId,
    effectiveFloorId,
    tenantQuery,
  ]);

  if (!hasAccess || !activeProperty || !activePropertyId) {
    return (
      <ReportGuardShell
        title="Pending Rent & Overdue Dues"
        isResolving={isAuthLoading || accessStatus === 'loading'}
      />
    );
  }

  const isPropertyMismatch = reports.propertyId !== activePropertyId;
  const isInitialLoading =
    isPropertyMismatch ||
    reports.loadStatus === 'idle' ||
    (reports.loadStatus === 'loading' && !dataset);
  const isBlockingError =
    !isPropertyMismatch && reports.loadStatus === 'error' && !dataset;

  const handleResetFilters = () => {
    setStatusFilter('all');
    setBuildingId('all');
    setFloorId('all');
    setDueStartDate('');
    setDueEndDate('');
    setTenantQuery('');
  };

  const filterErrorMessage =
    reportBuild && !reportBuild.ok ? reportBuild.error : null;

  const filterSummaryParts: string[] = [];
  if (statusFilter !== 'all') {
    const label = STATUS_FILTER_OPTIONS.find((o) => o.value === statusFilter)?.label;
    if (label) filterSummaryParts.push(label);
  }
  if (effectiveBuildingId !== 'all') {
    const bName = buildingOptions.find((b) => b.value === effectiveBuildingId)?.label;
    if (bName) filterSummaryParts.push(bName);
  }
  if (effectiveFloorId !== 'all') {
    const fName = floorOptions.find((f) => f.value === effectiveFloorId)?.label;
    if (fName) filterSummaryParts.push(fName);
  }
  if (tenantQuery.trim()) {
    filterSummaryParts.push(`Search: "${tenantQuery.trim()}"`);
  }

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={!isPropertyMismatch && reports.isRefreshing}
          onRefresh={() => {
            void reports.refreshReports();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Pending Rent & Dues"
          subtitle={`${activeProperty.name} · As of ${formatIsoDateToIndian(todayIst)} (IST)`}
          showBack
          rightAction={<StatusBadge label="IST Boundary" tone="warning" />}
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading pending dues..."
          description="Calculating outstanding and overdue billing period balances."
        />
      ) : isBlockingError || !dataset ? (
        <ReportBlockingError
          title="Could Not Load Pending Rent"
          message={
            reports.loadError ??
            'Unable to fetch billing periods and allocations right now.'
          }
          onRetry={() => {
            void reports.loadReports();
          }}
        />
      ) : (
        <>
          {reports.loadError ? (
            <ReportInlineRefreshError
              message={reports.loadError}
              isRefreshing={reports.isRefreshing}
              onRetry={() => {
                void reports.refreshReports();
              }}
            />
          ) : null}

          {reports.isTruncated ? (
            <ReportTruncationWarning
              truncatedEntities={reports.truncatedEntities}
            />
          ) : null}

          <SurfaceCard style={styles.filterCard}>
            <SectionHeader
              title="Filter Outstanding Dues"
              subtitle="Overdue = due date strictly before today (IST). Fully paid periods excluded."
            />

            <ReportFilterChipRow
              label="Due Status"
              options={STATUS_FILTER_OPTIONS}
              selectedValue={statusFilter}
              onSelect={setStatusFilter}
            />

            <ReportDateRangeInputs
              startLabel="Due From Date (YYYY-MM-DD)"
              endLabel="Due To Date (YYYY-MM-DD)"
              startDate={dueStartDate}
              endDate={dueEndDate}
              onChangeStartDate={setDueStartDate}
              onChangeEndDate={setDueEndDate}
              errorText={filterErrorMessage}
            />

            {buildingOptions.length > 2 ? (
              <ReportFilterChipRow
                label="Building"
                options={buildingOptions}
                selectedValue={effectiveBuildingId}
                onSelect={(val) => {
                  setBuildingId(val);
                  setFloorId('all');
                }}
              />
            ) : null}

            {floorOptions.length > 2 ? (
              <ReportFilterChipRow
                label="Floor"
                options={floorOptions}
                selectedValue={effectiveFloorId}
                onSelect={setFloorId}
              />
            ) : null}

            <AppInput
              label="Search Resident or Location"
              placeholder="Tenant name, room, or period..."
              value={tenantQuery}
              onChangeText={setTenantQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.resetRow}>
              <AppButton
                label="Reset Filters"
                variant="outline"
                size="sm"
                onPress={handleResetFilters}
              />
            </View>
          </SurfaceCard>

          {reportBuild && reportBuild.ok ? (
            <>
              <SurfaceCard style={styles.summaryCard}>
                <View style={styles.summaryGrid}>
                  <ReportSummaryMetric
                    label="Total Pending"
                    value={formatPaiseInr(reportBuild.report.totalPendingPaise)}
                    sublabel={`${reportBuild.report.pendingPeriodsCount} period${reportBuild.report.pendingPeriodsCount === 1 ? '' : 's'} · ${reportBuild.report.tenantCount} tenant${reportBuild.report.tenantCount === 1 ? '' : 's'}`}
                    tone="primary"
                  />
                  <ReportSummaryMetric
                    label="Total Overdue"
                    value={formatPaiseInr(reportBuild.report.totalOverduePaise)}
                    sublabel={`${reportBuild.report.overduePeriodsCount} past-due period${reportBuild.report.overduePeriodsCount === 1 ? '' : 's'}`}
                    tone={
                      reportBuild.report.overduePeriodsCount > 0
                        ? 'error'
                        : 'textPrimary'
                    }
                  />
                </View>
              </SurfaceCard>

              <ReportExportActionBar
                isTruncated={reports.isTruncated}
                buildCsv={() =>
                  buildPendingRentCsv({
                    ctx: {
                      hasPropertyAccess: permissions.hasPropertyAccess,
                      role: permissions.role,
                      propertyName: activeProperty.name,
                      generatedDateIst: todayIst,
                      isTruncated: reports.isTruncated,
                      truncatedEntities: reports.truncatedEntities,
                    },
                    report: reportBuild.report,
                    filterSummary: filterSummaryParts.join(' · ') || undefined,
                  })
                }
              />

              <SectionHeader
                title="Pending Billing Periods"
                subtitle={`${reportBuild.report.rows.length} outstanding period${reportBuild.report.rows.length === 1 ? '' : 's'}`}
              />

              {reportBuild.report.rows.length === 0 ? (
                <EmptyState
                  icon="check"
                  title="No Outstanding Rent Matches"
                  description="All matching billing periods are settled or no calculated periods match the selected filters."
                  actionLabel="Reset Filters"
                  onActionPress={handleResetFilters}
                />
              ) : (
                <View style={styles.listStack}>
                  {reportBuild.report.rows.map((row) => (
                    <SurfaceCard key={row.billingPeriodId} style={styles.itemCard}>
                      <View style={styles.itemHeader}>
                        <View style={styles.flex}>
                          <AppText variant="subheading" color="textPrimary">
                            {row.tenantName}
                          </AppText>
                          <AppText variant="caption" color="textSecondary">
                            {row.stayLabel}
                          </AppText>
                        </View>
                        <AppText
                          variant="heading"
                          color={row.isOverdue ? 'error' : 'primary'}
                          tabularNums>
                          {formatPaiseInr(row.remainingBalancePaise)}
                        </AppText>
                      </View>

                      <View style={styles.badgeRow}>
                        <StatusBadge
                          label={
                            row.isOverdue
                              ? `Overdue · ${row.overdueDays}d`
                              : 'Pending'
                          }
                          tone={row.isOverdue ? 'error' : 'warning'}
                        />
                        {row.isPartiallyPaid ? (
                          <StatusBadge label="Partially Paid" tone="info" />
                        ) : null}
                        {row.isActiveStay ? (
                          <StatusBadge label="Active Stay" tone="success" />
                        ) : (
                          <StatusBadge label="Closed Stay" tone="neutral" />
                        )}
                      </View>

                      <View
                        style={[
                          styles.detailBlock,
                          { borderTopColor: colors.divider },
                        ]}>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Billing Period
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.billingPeriodLabel}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Due Date
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.dueDateLabel}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Expected Rent
                          </AppText>
                          <AppText
                            variant="caption"
                            color="textPrimary"
                            tabularNums>
                            {formatPaiseInr(row.expectedAmountPaise)}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Allocated Paid
                          </AppText>
                          <AppText
                            variant="caption"
                            color="textPrimary"
                            tabularNums>
                            {formatPaiseInr(row.allocatedPaise)}
                          </AppText>
                        </View>
                      </View>
                    </SurfaceCard>
                  ))}
                </View>
              )}
            </>
          ) : null}
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    gap: Spacing.xxs,
  },
  filterCard: {
    gap: Spacing.md,
  },
  resetRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  summaryCard: {
    gap: Spacing.sm,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  listStack: {
    gap: Spacing.md,
  },
  itemCard: {
    gap: Spacing.sm,
  },
  itemHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  detailBlock: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
    gap: Spacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
});
