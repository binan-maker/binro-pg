import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppIcon, AppText, StatusBadge, SurfaceCard } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  PropertySwitcherCard,
  useAccess,
  usePropertyInvalidation,
} from '@/features/access';
import { formatPaiseInr } from '@/features/financial';
import { PaymentContext } from '@/features/payments/payment-context-core';
import { StructureContext } from '@/features/structure/structure-context-core';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIndianDate, formatIndianDateTimeIst } from '@/utils/format';

import { useOptionalHome } from './home-context-core';
import { resolveFoundationOverviewMetrics } from './overview-metrics';

export function FoundationOverviewCard() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { activeProperty, hasMultipleProperties, permissions } = useAccess();
  const structure = useContext(StructureContext);
  const payments = useContext(PaymentContext);
  const home = useOptionalHome();

  usePropertyInvalidation([
    'structure',
    'stays',
    'tenants',
    'agreements',
    'payments',
    'deposits',
    'property',
    'home',
  ]);

  const todayLabel = formatIndianDate(new Date());

  const locationSummary = activeProperty
    ? [activeProperty.city, activeProperty.state]
        .filter(Boolean)
        .join(', ')
    : '';

  const fallbackMetrics = resolveFoundationOverviewMetrics({
    activePropertyId: activeProperty?.id ?? null,
    structure,
    payments,
  });

  const isHomeReadyForProperty = Boolean(
    home &&
      activeProperty &&
      home.propertyId === activeProperty.id &&
      home.loadStatus === 'ready'
  );

  const roomsCount =
    isHomeReadyForProperty && home
      ? home.metrics.activeRoomsCount
      : fallbackMetrics.activeRoomsCount;
  const bedsCount =
    isHomeReadyForProperty && home
      ? home.metrics.occupiableBedsCount
      : fallbackMetrics.activeBedsCount;
  const occupiedCount =
    isHomeReadyForProperty && home
      ? home.metrics.occupiedBedsCount
      : fallbackMetrics.occupiedTenantsCount;
  const occupancyPercent =
    isHomeReadyForProperty && home
      ? home.metrics.occupancyPercent
      : bedsCount > 0
        ? Math.min(100, Math.round((occupiedCount * 100) / bedsCount))
        : 0;
  const collectedMonthPaise =
    isHomeReadyForProperty && home
      ? home.metrics.monthAllocatedCollectedPaise
      : fallbackMetrics.recordedRentPaise;
  const collectedLabel =
    isHomeReadyForProperty && home?.currentMonthLabel
      ? `Rent (${home.currentMonthLabel})`
      : 'Recorded Rent';

  const syncCaption =
    isHomeReadyForProperty && home?.lastLoadedAtIso
      ? `Synced ${formatIndianDateTimeIst(home.lastLoadedAtIso)}`
      : `${todayLabel} · Live property overview`;

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.propertyRow}>
          <View
            style={[styles.iconBox, { backgroundColor: colors.primarySurface }]}>
            <AppIcon name="building" size="md" color={colors.primary} />
          </View>
          <View style={styles.propertyText}>
            <AppText variant="subheading" color="textPrimary">
              {activeProperty ? activeProperty.name : 'No Property Connected'}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {activeProperty
                ? `${locationSummary ? `${locationSummary} · ` : ''}${activeProperty.currencyCode} · Active`
                : 'Property access unavailable'}
            </AppText>
          </View>
        </View>
        {activeProperty ? (
          <StatusBadge
            label={activeProperty.role === 'owner' ? 'Owner' : 'Warden'}
            tone={activeProperty.role === 'owner' ? 'success' : 'info'}
          />
        ) : (
          <StatusBadge label="No Access" tone="warning" />
        )}
      </View>

      {hasMultipleProperties ? <PropertySwitcherCard compact /> : null}

      <View style={[styles.divider, { backgroundColor: colors.divider }]} />

      <View style={styles.metricsGrid}>
        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.surfaceSubtle,
              minWidth: layout.isSmallPhone ? '46%' : 96,
            },
          ]}>
          <AppText variant="caption" color="textSecondary">
            Occupancy
          </AppText>
          <AppText variant="title" color="primary" tabularNums>
            {`${occupancyPercent}%`}
          </AppText>
          <AppText variant="caption" color="textMuted" tabularNums>
            {`${occupiedCount}/${bedsCount} beds · ${roomsCount} rms`}
          </AppText>
        </View>

        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.surfaceSubtle,
              minWidth: layout.isSmallPhone ? '46%' : 96,
            },
          ]}>
          <AppText variant="caption" color="textSecondary">
            Active Residents
          </AppText>
          <AppText variant="title" color="textPrimary" tabularNums>
            {String(
              isHomeReadyForProperty && home
                ? home.metrics.activeResidentsCount
                : occupiedCount
            )}
          </AppText>
          <AppText variant="caption" color="textMuted" tabularNums>
            {isHomeReadyForProperty && home
              ? `${home.metrics.vacantBedsCount} vacant bed${home.metrics.vacantBedsCount === 1 ? '' : 's'}`
              : 'Active stays'}
          </AppText>
        </View>

        <View
          style={[
            styles.metricBox,
            {
              backgroundColor: colors.surfaceSubtle,
              minWidth: layout.isSmallPhone ? '100%' : 112,
            },
          ]}>
          <AppText variant="caption" color="textSecondary">
            {collectedLabel}
          </AppText>
          <AppText variant="title" color="textPrimary" tabularNums>
            {formatPaiseInr(collectedMonthPaise)}
          </AppText>
          <AppText variant="caption" color="textMuted" tabularNums>
            {isHomeReadyForProperty && home
              ? `Pending ${formatPaiseInr(home.metrics.pendingRentPaise)}`
              : 'Allocated rent'}
          </AppText>
        </View>
      </View>

      <AppText variant="caption" color="textMuted">
        {permissions.canManageProperty
          ? `Owner workspace · ${syncCaption}`
          : `Warden workspace · ${syncCaption} · Financials read-only`}
      </AppText>
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  propertyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  propertyText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  divider: {
    height: LayoutConstants.borderWidth,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  metricBox: {
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: Radii.md,
    padding: Spacing.md,
    gap: Spacing.xxs,
  },
});
