import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppIcon, AppText, StatusBadge, SurfaceCard } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  PropertySwitcherCard,
  useAccess,
  usePropertyInvalidation,
} from '@/features/access';
import { PaymentContext } from '@/features/payments/payment-context-core';
import { StructureContext } from '@/features/structure/structure-context-core';
import { useTheme } from '@/hooks/use-theme';
import { formatIndianDate, formatInr } from '@/utils/format';

import { resolveFoundationOverviewMetrics } from './overview-metrics';

export function FoundationOverviewCard() {
  const { colors } = useTheme();
  const { activeProperty, hasMultipleProperties, permissions } = useAccess();
  const structure = useContext(StructureContext);
  const payments = useContext(PaymentContext);

  usePropertyInvalidation([
    'structure',
    'stays',
    'tenants',
    'agreements',
    'payments',
    'home',
  ]);

  const todayLabel = formatIndianDate(new Date());

  const locationSummary = activeProperty
    ? [activeProperty.city, activeProperty.state]
        .filter(Boolean)
        .join(', ')
    : '';

  const {
    activeRoomsCount,
    activeBedsCount,
    occupiedTenantsCount,
    recordedRentPaise,
  } = resolveFoundationOverviewMetrics({
    activePropertyId: activeProperty?.id ?? null,
    structure,
    payments,
  });

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.propertyRow}>
          <View style={[styles.iconBox, { backgroundColor: colors.primarySurface }]}>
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
        <View style={[styles.metricBox, { backgroundColor: colors.surfaceSubtle }]}>
          <AppText variant="caption" color="textSecondary">
            Rooms / Beds
          </AppText>
          <AppText variant="title" color="textPrimary">
            {`${activeRoomsCount} / ${activeBedsCount}`}
          </AppText>
        </View>

        <View style={[styles.metricBox, { backgroundColor: colors.surfaceSubtle }]}>
          <AppText variant="caption" color="textSecondary">
            Active Tenants
          </AppText>
          <AppText variant="title" color="textPrimary">
            {String(occupiedTenantsCount)}
          </AppText>
        </View>

        <View style={[styles.metricBox, { backgroundColor: colors.surfaceSubtle }]}>
          <AppText variant="caption" color="textSecondary">
            Recorded Rent
          </AppText>
          <AppText variant="title" color="textPrimary">
            {formatInr(recordedRentPaise)}
          </AppText>
        </View>
      </View>

      <AppText variant="caption" color="textMuted">
        {permissions.canManageProperty
          ? `Owner workspace · ${todayLabel} · Live occupancy & financial sync active`
          : `Warden workspace · ${todayLabel} · Resident operations active, financials read-only`}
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
    gap: Spacing.sm,
  },
  metricBox: {
    flex: 1,
    borderRadius: Radii.md,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
});
