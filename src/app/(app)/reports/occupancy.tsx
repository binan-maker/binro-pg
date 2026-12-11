import { useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppText,
  EmptyState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import {
  buildOccupancyCsv,
  buildOccupancyReport,
  type OccupancyRoomAvailabilityFilter,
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
import { useTheme } from '@/hooks/use-theme';

const ROOM_FILTER_OPTIONS: readonly {
  value: OccupancyRoomAvailabilityFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All Rooms' },
  { value: 'has_vacant', label: 'Has Vacant Beds' },
  { value: 'fully_occupied', label: 'Fully Occupied' },
  { value: 'has_unavailable', label: 'Unavailable / Inactive' },
];

export default function OccupancyReportScreen() {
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
  const [roomFilter, setRoomFilter] =
    useState<OccupancyRoomAvailabilityFilter>('all');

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

  const report = useMemo(() => {
    if (!dataset) {
      return null;
    }
    return buildOccupancyReport({
      dataset,
      filter: {
        buildingId:
          effectiveBuildingId !== 'all' ? effectiveBuildingId : null,
        floorId: effectiveFloorId !== 'all' ? effectiveFloorId : null,
        roomFilter,
      },
    });
  }, [dataset, effectiveBuildingId, effectiveFloorId, roomFilter]);

  if (!hasAccess || !activeProperty || !activePropertyId) {
    return (
      <ReportGuardShell
        title="Occupancy & Vacant Beds"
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
    setRoomFilter('all');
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
  if (roomFilter !== 'all') {
    const rName = ROOM_FILTER_OPTIONS.find((r) => r.value === roomFilter)?.label;
    if (rName) filterSummaryParts.push(rName);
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
          title="Occupancy & Vacant Beds"
          subtitle={`${activeProperty.name} · Building, floor & room capacity`}
          showBack
          rightAction={
            <StatusBadge
              label={report ? `${report.totals.occupancyPercent}%` : 'Live'}
              tone="info"
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading occupancy report..."
          description="Calculating active bed capacity and room utilization."
        />
      ) : isBlockingError || !dataset || !report ? (
        <ReportBlockingError
          title="Could Not Load Occupancy Report"
          message={
            reports.loadError ??
            'Unable to load buildings, rooms, and active stays right now.'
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
              title="Scope & Room Filters"
              subtitle="Counts only valid occupiable beds; excludes historical stays and inactive beds"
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
              label="Room Availability"
              options={ROOM_FILTER_OPTIONS}
              selectedValue={roomFilter}
              onSelect={setRoomFilter}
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

          <SurfaceCard style={styles.summaryCard}>
            <View style={styles.summaryGrid}>
              <ReportSummaryMetric
                label="Occupancy"
                value={`${report.totals.occupancyPercent}%`}
                sublabel={`${report.totals.occupiedBedsCount} / ${report.totals.validBedsCount} valid beds`}
                tone="primary"
              />
              <ReportSummaryMetric
                label="Vacant Beds"
                value={`${report.totals.vacantBedsCount}`}
                sublabel={`${report.totals.roomsCount} room${report.totals.roomsCount === 1 ? '' : 's'} · ${report.totals.unavailableBedsCount + report.totals.inactiveBedsCount} unavailable/inactive`}
                tone={report.totals.vacantBedsCount > 0 ? 'success' : 'textPrimary'}
              />
            </View>
          </SurfaceCard>

          <ReportExportActionBar
            isTruncated={reports.isTruncated}
            buildCsv={() =>
              buildOccupancyCsv({
                ctx: {
                  hasPropertyAccess: permissions.hasPropertyAccess,
                  role: permissions.role,
                  propertyName: activeProperty.name,
                  generatedDateIst: todayIst,
                  isTruncated: reports.isTruncated,
                  truncatedEntities: reports.truncatedEntities,
                },
                report,
                filterSummary: filterSummaryParts.join(' · ') || undefined,
              })
            }
          />

          {report.buildingSummaries.length > 0 ? (
            <>
              <SectionHeader
                title="Building Breakdown"
                subtitle={`${report.buildingSummaries.length} building${report.buildingSummaries.length === 1 ? '' : 's'} in scope`}
              />
              <View style={styles.listStack}>
                {report.buildingSummaries.map((b) => (
                  <SurfaceCard key={b.buildingId} style={styles.itemCard}>
                    <View style={styles.itemHeader}>
                      <View style={styles.flex}>
                        <AppText variant="subheading" color="textPrimary">
                          {b.buildingName}
                        </AppText>
                        <AppText variant="caption" color="textSecondary">
                          {b.activeFloorsCount} active floor{b.activeFloorsCount === 1 ? '' : 's'} · {b.activeRoomsCount} active room{b.activeRoomsCount === 1 ? '' : 's'}
                        </AppText>
                      </View>
                      <StatusBadge
                        label={`${b.occupancyPercent}% Occupied`}
                        tone={b.vacantBedsCount > 0 ? 'info' : 'success'}
                      />
                    </View>
                    <View style={styles.statsRow}>
                      <AppText variant="caption" color="textPrimary" tabularNums>
                        Valid: {b.validBedsCount}
                      </AppText>
                      <AppText variant="caption" color="textPrimary" tabularNums>
                        Occupied: {b.occupiedBedsCount}
                      </AppText>
                      <AppText variant="caption" color="success" tabularNums>
                        Vacant: {b.vacantBedsCount}
                      </AppText>
                      {b.unavailableBedsCount + b.inactiveBedsCount > 0 ? (
                        <AppText variant="caption" color="textMuted" tabularNums>
                          Inactive/Unavail:{' '}
                          {b.unavailableBedsCount + b.inactiveBedsCount}
                        </AppText>
                      ) : null}
                    </View>
                  </SurfaceCard>
                ))}
              </View>
            </>
          ) : null}

          <SectionHeader
            title="Room Utilization"
            subtitle={`${report.roomRows.length} room${report.roomRows.length === 1 ? '' : 's'} matching`}
          />

          {report.roomRows.length === 0 ? (
            <EmptyState
              icon="bed"
              title="No Matching Rooms"
              description="No rooms match the selected building, floor, or availability filters."
              actionLabel="Reset Filters"
              onActionPress={handleResetFilters}
            />
          ) : (
            <View style={styles.listStack}>
              {report.roomRows.map((room) => (
                <SurfaceCard key={room.roomId} style={styles.itemCard}>
                  <View style={styles.itemHeader}>
                    <View style={styles.flex}>
                      <AppText variant="subheading" color="textPrimary">
                        Room {room.roomLabel}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {room.buildingName} · {room.floorLabel}
                      </AppText>
                    </View>
                    <StatusBadge
                      label={
                        room.vacantBedsCount > 0
                          ? `${room.vacantBedsCount} Vacant`
                          : room.validBedsCount === 0
                            ? 'No Valid Beds'
                            : 'Full'
                      }
                      tone={
                        room.vacantBedsCount > 0
                          ? 'success'
                          : room.validBedsCount === 0
                            ? 'neutral'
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
                        Valid / Occupied / Vacant
                      </AppText>
                      <AppText variant="caption" color="textPrimary" tabularNums>
                        {room.validBedsCount} / {room.occupiedBedsCount} /{' '}
                        {room.vacantBedsCount} ({room.occupancyPercent}%)
                      </AppText>
                    </View>
                    {room.unavailableBedsCount + room.inactiveBedsCount > 0 ? (
                      <View style={styles.detailRow}>
                        <AppText variant="caption" color="textMuted">
                          Unavailable / Inactive Beds
                        </AppText>
                        <AppText
                          variant="caption"
                          color="textSecondary"
                          tabularNums>
                          {room.unavailableBedsCount + room.inactiveBedsCount}
                        </AppText>
                      </View>
                    ) : null}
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
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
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
