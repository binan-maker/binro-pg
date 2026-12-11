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
  buildSecurityDepositRegisterCsv,
  buildSecurityDepositRegisterReport,
  type DepositRegisterStatusFilter,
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

const DEPOSIT_STATUS_OPTIONS: readonly {
  value: DepositRegisterStatusFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Deposits' },
  { value: 'open', label: 'Open' },
  { value: 'settled', label: 'Settled' },
];

export default function SecurityDepositRegisterScreen() {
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

  const [statusFilter, setStatusFilter] =
    useState<DepositRegisterStatusFilter>('all');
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
    return buildSecurityDepositRegisterReport({
      dataset,
      filter: {
        status: statusFilter,
        buildingId:
          effectiveBuildingId !== 'all' ? effectiveBuildingId : null,
        floorId: effectiveFloorId !== 'all' ? effectiveFloorId : null,
        startDate: startDate || null,
        endDate: endDate || null,
        tenantQuery,
      },
    });
  }, [
    dataset,
    statusFilter,
    effectiveBuildingId,
    effectiveFloorId,
    startDate,
    endDate,
    tenantQuery,
  ]);

  if (!hasAccess || !activeProperty || !activePropertyId) {
    return (
      <ReportGuardShell
        title="Security Deposit Register"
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
    setStartDate('');
    setEndDate('');
    setTenantQuery('');
  };

  const filterErrorMessage =
    reportBuild && !reportBuild.ok ? reportBuild.error : null;

  const filterSummaryParts: string[] = [];
  if (statusFilter !== 'all') {
    filterSummaryParts.push(statusFilter === 'open' ? 'Open' : 'Settled');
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
          title="Security Deposit Register"
          subtitle={`${activeProperty.name} · Held balances & settlements`}
          showBack
          rightAction={
            <StatusBadge
              label={permissions.canManageDeposits ? 'Owner' : 'Read-Only'}
              tone={permissions.canManageDeposits ? 'success' : 'info'}
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading deposit register..."
          description="Calculating deposit receipts, deductions, refunds, and held balances."
        />
      ) : isBlockingError || !dataset ? (
        <ReportBlockingError
          title="Could Not Load Deposit Register"
          message={
            reports.loadError ??
            'Unable to load security deposits and transactions right now.'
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
              title="Filter Security Deposits"
              subtitle="Held Balance = Posted Receipts − Deductions − Refunds (reversed entries excluded)"
            />

            <ReportFilterChipRow
              label="Settlement Status"
              options={DEPOSIT_STATUS_OPTIONS}
              selectedValue={statusFilter}
              onSelect={setStatusFilter}
            />

            <ReportDateRangeInputs
              startLabel="Activity From (YYYY-MM-DD)"
              endLabel="Activity To (YYYY-MM-DD)"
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
              label="Search Resident or Stay"
              placeholder="Tenant name or room/bed location..."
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
                    label="Total Held Balance"
                    value={formatPaiseInr(
                      reportBuild.report.totalHeldBalancePaise
                    )}
                    sublabel={`${reportBuild.report.openCount} open · ${reportBuild.report.settledCount} settled`}
                    tone="primary"
                  />
                  <ReportSummaryMetric
                    label="Remaining to Collect"
                    value={formatPaiseInr(
                      reportBuild.report.totalRemainingToCollectPaise
                    )}
                    sublabel={`Receipts ${formatPaiseInr(reportBuild.report.totalReceiptsPaise)} · Refunds ${formatPaiseInr(reportBuild.report.totalRefundsPaise)}`}
                    tone={
                      reportBuild.report.totalRemainingToCollectPaise > 0
                        ? 'warning'
                        : 'textPrimary'
                    }
                  />
                </View>
              </SurfaceCard>

              <ReportExportActionBar
                isTruncated={reports.isTruncated}
                buildCsv={() =>
                  buildSecurityDepositRegisterCsv({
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
                title="Deposit Register"
                subtitle={`${reportBuild.report.rows.length} deposit record${reportBuild.report.rows.length === 1 ? '' : 's'}`}
              />

              {reportBuild.report.rows.length === 0 ? (
                <EmptyState
                  icon="payments"
                  title="No Security Deposits Match"
                  description="No security deposit records match the selected filters in this property."
                  actionLabel="Reset Filters"
                  onActionPress={handleResetFilters}
                />
              ) : (
                <View style={styles.listStack}>
                  {reportBuild.report.rows.map((row) => (
                    <SurfaceCard key={row.depositId} style={styles.itemCard}>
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
                          {formatPaiseInr(row.heldBalancePaise)}
                        </AppText>
                      </View>

                      <View style={styles.badgeRow}>
                        <StatusBadge
                          label={row.status === 'open' ? 'Open' : 'Settled'}
                          tone={row.status === 'open' ? 'info' : 'success'}
                        />
                        {row.remainingToCollectPaise !== null &&
                        row.remainingToCollectPaise > 0 ? (
                          <StatusBadge
                            label={`Collect ${formatPaiseInr(row.remainingToCollectPaise)}`}
                            tone="warning"
                          />
                        ) : null}
                        {row.reversedTransactionCount > 0 ? (
                          <StatusBadge
                            label={`${row.reversedTransactionCount} Reversed`}
                            tone="neutral"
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
                            Expected Deposit
                          </AppText>
                          <AppText
                            variant="caption"
                            color="textPrimary"
                            tabularNums>
                            {row.expectedAmountPaise !== null
                              ? formatPaiseInr(row.expectedAmountPaise)
                              : 'Not specified'}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            Receipts / Deductions / Refunds
                          </AppText>
                          <AppText
                            variant="caption"
                            color="textPrimary"
                            tabularNums>
                            {formatPaiseInr(row.receiptTotalPaise)} /{' '}
                            {formatPaiseInr(row.deductionTotalPaise)} /{' '}
                            {formatPaiseInr(row.refundTotalPaise)}
                          </AppText>
                        </View>
                        <View style={styles.detailRow}>
                          <AppText variant="caption" color="textMuted">
                            {row.status === 'settled'
                              ? 'Settled Date'
                              : 'Latest Activity Date'}
                          </AppText>
                          <AppText variant="caption" color="textPrimary">
                            {row.settledDateLabel ?? row.relevantDateLabel}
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
