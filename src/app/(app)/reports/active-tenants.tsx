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
  buildActiveTenantRegisterCsv,
  buildActiveTenantRegisterReport,
  type TenantRegisterAgreementFilter,
} from '@/features/reports';
import {
  ReportBlockingError,
  ReportExportActionBar,
  ReportFilterChipRow,
  ReportGuardShell,
  ReportInlineRefreshError,
  ReportSummaryMetric,
  ReportTruncationWarning,
  useReportScreenData,
} from '@/features/reports/components/ReportCommon';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import { formatTenantPhoneDisplay } from '@/features/tenants';
import { useTheme } from '@/hooks/use-theme';

const AGREEMENT_FILTER_OPTIONS: readonly {
  value: TenantRegisterAgreementFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Stays' },
  { value: 'active', label: 'Active Agreement' },
  { value: 'draft', label: 'Draft Agreement' },
  { value: 'no_agreement', label: 'No Agreement' },
];

export default function ActiveTenantRegisterScreen() {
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

  const [buildingId, setBuildingId] = useState<string>('all');
  const [floorId, setFloorId] = useState<string>('all');
  const [agreementStatus, setAgreementStatus] =
    useState<TenantRegisterAgreementFilter>('all');
  const [tenantQuery, setTenantQuery] = useState<string>('');
  const [includePhoneInOwnerCsv, setIncludePhoneInOwnerCsv] = useState(false);

  const dataset =
    activePropertyId && reports.propertyId === activePropertyId
      ? reports.dataset
      : null;

  const todayIst = reports.todayIst ?? getTodayIndianIsoDate();
  const isOwner = permissions.role === 'owner';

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

  const report = useMemo(() => {
    if (!dataset) {
      return null;
    }
    return buildActiveTenantRegisterReport({
      dataset,
      canViewPhone: permissions.canViewTenants,
      filter: {
        buildingId:
          effectiveBuildingId !== 'all' ? effectiveBuildingId : null,
        floorId: effectiveFloorId !== 'all' ? effectiveFloorId : null,
        agreementStatus,
        tenantQuery,
      },
    });
  }, [
    dataset,
    permissions.canViewTenants,
    effectiveBuildingId,
    effectiveFloorId,
    agreementStatus,
    tenantQuery,
  ]);

  if (!hasAccess || !activeProperty || !activePropertyId) {
    return (
      <ReportGuardShell
        title="Active Tenant Register"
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
    setBuildingId('all');
    setFloorId('all');
    setAgreementStatus('all');
    setTenantQuery('');
    setIncludePhoneInOwnerCsv(false);
  };

  const filterSummaryParts: string[] = [];
  if (effectiveBuildingId !== 'all') {
    const bName = buildingOptions.find((b) => b.value === effectiveBuildingId)?.label;
    if (bName) filterSummaryParts.push(bName);
  }
  if (effectiveFloorId !== 'all') {
    const fName = floorOptions.find((f) => f.value === effectiveFloorId)?.label;
    if (fName) filterSummaryParts.push(fName);
  }
  if (agreementStatus !== 'all') {
    const aName = AGREEMENT_FILTER_OPTIONS.find(
      (a) => a.value === agreementStatus
    )?.label;
    if (aName) filterSummaryParts.push(aName);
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
          title="Active Tenant Register"
          subtitle={`${activeProperty.name} · Current residents only`}
          showBack
          rightAction={
            <StatusBadge
              label={report ? `${report.activeStaysCount} Active` : 'Register'}
              tone="success"
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading active tenant register..."
          description="Compiling current active stays, beds, and rent agreement statuses."
        />
      ) : isBlockingError || !dataset || !report ? (
        <ReportBlockingError
          title="Could Not Load Active Tenant Register"
          message={
            reports.loadError ??
            'Unable to fetch current stays and tenant records right now.'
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
              title="Filter Active Residents"
              subtitle="Includes active stays only; vacated and transferred historical stays are excluded"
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

            <ReportFilterChipRow
              label="Rent Agreement Status"
              options={AGREEMENT_FILTER_OPTIONS}
              selectedValue={agreementStatus}
              onSelect={setAgreementStatus}
            />

            <AppInput
              label="Search Resident, Room, or Bed"
              placeholder="Name, room, or agreement reference..."
              value={tenantQuery}
              onChangeText={setTenantQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />

            {isOwner ? (
              <View style={styles.privacyRow}>
                <View style={styles.flex}>
                  <AppText variant="caption" color="textPrimary">
                    Include Primary Phone in CSV Export
                  </AppText>
                  <AppText variant="caption" color="textMuted">
                    Off by default to avoid exporting personal phone numbers unnecessarily.
                  </AppText>
                </View>
                <AppButton
                  label={includePhoneInOwnerCsv ? 'Included' : 'Omitted'}
                  size="sm"
                  variant={includePhoneInOwnerCsv ? 'primary' : 'outline'}
                  onPress={() => setIncludePhoneInOwnerCsv((prev) => !prev)}
                />
              </View>
            ) : null}

            <View style={styles.resetRow}>
              <AppButton
                label="Reset Filters"
                variant="outline"
                size="sm"
                onPress={handleResetFilters}
              />
            </View>
          </SurfaceCard>

          <SurfaceCard style={styles.summaryCard}>
            <View style={styles.summaryGrid}>
              <ReportSummaryMetric
                label="Active Stays"
                value={`${report.activeStaysCount}`}
                sublabel={`${report.withActiveAgreementCount} with active agreement`}
                tone="primary"
              />
              <ReportSummaryMetric
                label="Needs Attention"
                value={`${report.withoutAgreementCount + report.withDraftAgreementCount}`}
                sublabel={`${report.withDraftAgreementCount} draft · ${report.withoutAgreementCount} without agreement`}
                tone={
                  report.withoutAgreementCount > 0 ? 'warning' : 'textPrimary'
                }
              />
            </View>
          </SurfaceCard>

          <ReportExportActionBar
            isTruncated={reports.isTruncated}
            buildCsv={() =>
              buildActiveTenantRegisterCsv({
                ctx: {
                  hasPropertyAccess: permissions.hasPropertyAccess,
                  role: permissions.role,
                  propertyName: activeProperty.name,
                  generatedDateIst: todayIst,
                  isTruncated: reports.isTruncated,
                  truncatedEntities: reports.truncatedEntities,
                },
                report,
                includePhoneForOwner: isOwner && includePhoneInOwnerCsv,
                filterSummary: filterSummaryParts.join(' · ') || undefined,
              })
            }
          />

          <SectionHeader
            title="Current Residents"
            subtitle={`${report.rows.length} active stay${report.rows.length === 1 ? '' : 's'}`}
          />

          {report.rows.length === 0 ? (
            <EmptyState
              icon="tenants"
              title="No Matching Active Stays"
              description="No active resident stays match the current filters."
              actionLabel="Reset Filters"
              onActionPress={handleResetFilters}
            />
          ) : (
            <View style={styles.listStack}>
              {report.rows.map((row) => (
                <SurfaceCard key={row.stayId} style={styles.itemCard}>
                  <View style={styles.itemHeader}>
                    <View style={styles.flex}>
                      <AppText variant="subheading" color="textPrimary">
                        {row.tenantName}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {row.locationLabel}
                      </AppText>
                    </View>
                    <StatusBadge
                      label={
                        row.agreementStatus === 'active'
                          ? 'Agreement Active'
                          : row.agreementStatus === 'draft'
                            ? 'Agreement Draft'
                            : row.agreementStatus === 'none'
                              ? 'No Agreement'
                              : row.agreementStatus
                      }
                      tone={
                        row.agreementStatus === 'active'
                          ? 'success'
                          : row.agreementStatus === 'draft'
                            ? 'info'
                            : 'warning'
                      }
                    />
                  </View>

                  <View
                    style={[
                      styles.detailBlock,
                      { borderTopColor: colors.divider },
                    ]}>
                    <View style={styles.detailRow}>
                      <AppText variant="caption" color="textMuted">
                        Check-in Date
                      </AppText>
                      <AppText variant="caption" color="textPrimary">
                        {row.checkInDateLabel}
                      </AppText>
                    </View>
                    {permissions.canViewTenants && row.tenantPhoneE164 ? (
                      <View style={styles.detailRow}>
                        <AppText variant="caption" color="textMuted">
                          Primary Phone
                        </AppText>
                        <AppText variant="caption" color="textPrimary">
                          {formatTenantPhoneDisplay(row.tenantPhoneE164)}
                        </AppText>
                      </View>
                    ) : null}
                    <View style={styles.detailRow}>
                      <AppText variant="caption" color="textMuted">
                        Rent Cycle
                      </AppText>
                      <AppText variant="caption" color="textPrimary">
                        {row.agreementBillingCycle === 'monthly'
                          ? 'Monthly'
                          : row.agreementBillingCycle === 'daily'
                            ? 'Daily'
                            : 'Not Configured'}
                      </AppText>
                    </View>
                  </View>
                </SurfaceCard>
              ))}
            </View>
          )}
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
  privacyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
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
