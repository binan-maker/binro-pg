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
  buildMonthlyCollectionCsv,
  buildMonthlyRentCollectionReport,
  getMonthKeyFromIso,
  listSelectableReportMonths,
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
import { formatPaiseInr } from '@/utils/format';

export default function MonthlyRentCollectionReportScreen() {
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

  const defaultMonthKey = useMemo(
    () => getMonthKeyFromIso(reports.todayIst ?? getTodayIndianIsoDate()),
    [reports.todayIst]
  );

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(defaultMonthKey);
  const [buildingId, setBuildingId] = useState<string>('all');
  const [floorId, setFloorId] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [tenantQuery, setTenantQuery] = useState<string>('');

  const dataset =
    activePropertyId && reports.propertyId === activePropertyId
      ? reports.dataset
      : null;

  const todayIst = reports.todayIst ?? getTodayIndianIsoDate();

  const monthOptions = useMemo(
    () => listSelectableReportMonths(todayIst, dataset),
    [todayIst, dataset]
  );

  const effectiveMonthKey = monthOptions.some(
    (m) => m.monthKey === selectedMonthKey
  )
    ? selectedMonthKey
    : defaultMonthKey;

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
    return buildMonthlyRentCollectionReport({
      dataset,
      filter: {
        monthKey: effectiveMonthKey,
        startDate: startDate || null,
        endDate: endDate || null,
        buildingId:
          effectiveBuildingId !== 'all' ? effectiveBuildingId : null,
        floorId: effectiveFloorId !== 'all' ? effectiveFloorId : null,
        tenantQuery,
      },
    });
  }, [
    dataset,
    effectiveMonthKey,
    startDate,
    endDate,
    effectiveBuildingId,
    effectiveFloorId,
    tenantQuery,
  ]);

  if (!hasAccess || !activeProperty || !activePropertyId) {
    return (
      <ReportGuardShell
        title="Monthly Rent Collection"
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
    setSelectedMonthKey(defaultMonthKey);
    setBuildingId('all');
    setFloorId('all');
    setStartDate('');
    setEndDate('');
    setTenantQuery('');
  };

  const filterErrorMessage =
    reportBuild && !reportBuild.ok ? reportBuild.error : null;

  const filterSummaryParts: string[] = [];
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
          title="Monthly Rent Collection"
          subtitle={`${activeProperty.name} · Active allocations (IST)`}
          showBack
          rightAction={
            <StatusBadge
              label={
                reportBuild?.ok
                  ? reportBuild.report.monthOption.label
                  : 'Register'
              }
              tone="info"
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading collection register..."
          description="Compiling posted payments and active rent allocations for this property."
        />
      ) : isBlockingError || !dataset ? (
        <ReportBlockingError
          title="Could Not Load Collection Register"
          message={
            reports.loadError ??
            'Unable to fetch property payment and allocation data right now.'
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
              title="Reporting Period & Filters"
              subtitle="Excludes reversed payments, reversed allocations, and unallocated advances"
            />

            <ReportFilterChipRow
              label="Reporting Month (IST Payment Date)"
              options={monthOptions.map((m) => ({
                value: m.monthKey,
                label: m.label,
              }))}
              selectedValue={effectiveMonthKey}
              onSelect={setSelectedMonthKey}
            />

            <ReportDateRangeInputs
              startLabel="Optional From Date (within month)"
              endLabel="Optional To Date (within month)"
              startDate={startDate}
              endDate={endDate}
              onChangeStartDate={setStartDate}
              onChangeEndDate={setEndDate}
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
              label="Search Resident, Stay, or Reference"
              placeholder="Tenant name, room, payment method, or reference..."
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
                    label={`Allocated Rent (${reportBuild.report.monthOption.label})`}
                    value={formatPaiseInr(
                      reportBuild.report.totalAllocatedRentPaise
                    )}
                    sublabel={`${reportBuild.report.allocationCount} allocation${reportBuild.report.allocationCount === 1 ? '' : 's'} · ${reportBuild.report.tenantCount} resident${reportBuild.report.tenantCount === 1 ? '' : 's'}`}
                    tone="primary"
                  />
                  <ReportSummaryMetric
                    label="Posted Receipts in Period"
                    value={formatPaiseInr(
                      reportBuild.report.totalPostedReceiptsInScopePaise
                    )}
                    sublabel={
                      reportBuild.report.unallocatedAdvancesInScopePaise > 0
                        ? `${formatPaiseInr(reportBuild.report.unallocatedAdvancesInScopePaise)} unallocated advance excluded`
                        : `${reportBuild.report.paymentCount} posted payment${reportBuild.report.paymentCount === 1 ? '' : 's'}`
                    }
                  />
                </View>
              </SurfaceCard>

              <ReportExportActionBar
                isTruncated={reports.isTruncated}
                buildCsv={() =>
                  buildMonthlyCollectionCsv({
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
                title="Collection Register"
                subtitle={`${reportBuild.report.rows.length} allocated rent entr${reportBuild.report.rows.length === 1 ? 'y' : 'ies'}`}
              />

              {reportBuild.report.rows.length === 0 ? (
                <EmptyState
                  icon="rupee"
                  title="No Allocated Rent in Selected Period"
                  description="No active rent allocations match this reporting month and filter selection. Unallocated advance receipts and reversed entries are excluded."
                  actionLabel="Reset Filters"
                  onActionPress={handleResetFilters}
                />
              ) : (
                <View style={styles.listStack}>
                  {reportBuild.report.rows.map((row) => (
                    <SurfaceCard key={row.allocationId} style={styles.itemCard}>
                      <View style={styles.itemHeader}>
                        <View style={styles.flex}>
                          <AppText variant="subheading" color="textPrimary">
                            {row.tenantName}
                          </AppText>
                          <AppText variant="caption" color="textSecondary">
                            {row.stayLabel}
                          </AppText>
                        </View>
                        <AppText variant="heading" color="primary" tabularNums>
                          {formatPaiseInr(row.allocatedAmountPaise)}
                        </AppText>
                      </View>

                      <View style={styles.badgeRow}>
                        <StatusBadge label="Active Allocation" tone="success" />
                        {row.isPartialPaymentAllocation ? (
                          <StatusBadge
                            label={`Part of ${formatPaiseInr(row.paymentTotalPaise)} payment`}
                            tone="info"
                          />
                        ) : null}
                      </View>

                      <View
                        style={[
                          styles.detailBlock,
                          { borderTopColor: colors.divider },
                        ]}>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Payment Date
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.paymentDateLabel}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Method & Reference
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.paymentDisplayIdentifier}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Billing Period
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.billingPeriodLabel}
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
