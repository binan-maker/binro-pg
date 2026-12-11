import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import {
  AppButton,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import type {
  TenantStayAvailabilityStatus,
  TenantStayRecord,
} from '@/features/tenants/types';
import { useTheme } from '@/hooks/use-theme';
import {
  buildCreateDepositRoute,
  buildDepositDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

import { useDeposits } from '../deposit-context-core';
import { getDepositStatusBadge } from './DepositSummaryCard';

export interface StayDepositSectionProps {
  tenantId: string;
  tenantName: string;
  stays: readonly TenantStayRecord[];
  activeStay: TenantStayRecord | null;
  selectedStayId?: string | null;
  stayStatus: TenantStayAvailabilityStatus;
  canViewDeposits: boolean;
  canManageDeposits: boolean;
  focusNonce?: number;
}

export function StayDepositSection({
  tenantId,
  tenantName,
  stays,
  activeStay,
  selectedStayId: selectedStayIdProp,
  stayStatus,
  canViewDeposits,
  canManageDeposits,
  focusNonce = 0,
}: StayDepositSectionProps) {
  const { colors } = useTheme();
  const { stayDeposit, loadStayDeposit, refreshStayDeposit } = useDeposits();

  const selectedStay =
    (selectedStayIdProp
      ? stays.find((s) => s.id === selectedStayIdProp)
      : undefined) ??
    activeStay ??
    stays[0] ??
    null;
  const targetStayId = selectedStay?.id ?? null;

  useEffect(() => {
    if (!canViewDeposits || stayStatus !== 'ready' || !targetStayId) {
      return;
    }
    if (
      stayDeposit.stayId === targetStayId &&
      stayDeposit.loadStatus === 'ready' &&
      focusNonce > 0
    ) {
      void refreshStayDeposit();
      return;
    }
    if (stayDeposit.stayId !== targetStayId || stayDeposit.loadStatus === 'idle') {
      void loadStayDeposit(targetStayId);
    }
  }, [
    canViewDeposits,
    stayStatus,
    targetStayId,
    focusNonce,
    stayDeposit.stayId,
    stayDeposit.loadStatus,
    loadStayDeposit,
    refreshStayDeposit,
  ]);

  if (!canViewDeposits || !selectedStay) {
    return null;
  }

  const isLoading =
    stayDeposit.stayId !== selectedStay.id ||
    stayDeposit.loadStatus === 'idle' ||
    stayDeposit.loadStatus === 'loading';

  const deposit =
    stayDeposit.stayId === selectedStay.id ? stayDeposit.deposit : null;
  const balance =
    stayDeposit.stayId === selectedStay.id ? stayDeposit.balance : null;

  return (
    <View style={styles.root}>
      <SectionHeader
        title="Security Deposit"
        subtitle={`Scoped to stay starting ${formatIsoDateToIndian(selectedStay.checkInDate)}`}
        actionLabel={
          deposit
            ? 'Open Deposit'
            : canManageDeposits && selectedStay.status === 'active'
              ? 'Create Deposit'
              : undefined
        }
        onActionPress={
          deposit
            ? () => router.push(buildDepositDetailRoute(deposit.id))
            : canManageDeposits && selectedStay.status === 'active'
              ? () =>
                  router.push(
                    buildCreateDepositRoute({
                      tenantId,
                      stayId: selectedStay.id,
                    })
                  )
              : undefined
        }
      />

      {isLoading ? (
        <LoadingState
          title="Loading security deposit..."
          description="Checking held balance and transactions for this stay."
        />
      ) : stayDeposit.loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Deposit"
          message={
            stayDeposit.loadError ??
            'Unable to fetch security deposit details for this stay.'
          }
          onRetry={() => {
            void loadStayDeposit(selectedStay.id);
          }}
        />
      ) : !deposit || !balance ? (
        <EmptyState
          icon="shield"
          title="No Security Deposit Created"
          description={
            selectedStay.status === 'active'
              ? canManageDeposits
                ? `No security deposit record exists yet for ${tenantName}'s active stay.`
                : `No security deposit record exists for ${tenantName}'s active stay. Only the property owner can create one.`
              : 'New security deposits can only be created for active stays.'
          }
          actionLabel={
            canManageDeposits && selectedStay.status === 'active'
              ? 'Create Security Deposit'
              : undefined
          }
          onActionPress={
            canManageDeposits && selectedStay.status === 'active'
              ? () =>
                  router.push(
                    buildCreateDepositRoute({
                      tenantId,
                      stayId: selectedStay.id,
                    })
                  )
              : undefined
          }
        />
      ) : (
        <SurfaceCard style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.flex}>
              <AppText variant="label" color="textSecondary">
                Held Deposit Balance
              </AppText>
              <AppText variant="title" color="primary" tabularNums>
                {formatPaiseInr(balance.heldBalancePaise)}
              </AppText>
            </View>
            <StatusBadge
              label={getDepositStatusBadge(deposit.status).label}
              tone={getDepositStatusBadge(deposit.status).tone}
            />
          </View>

          <View style={[styles.divider, { borderTopColor: colors.divider }]} />

          <View style={styles.metricsRow}>
            <View style={styles.metricCell}>
              <AppText variant="caption" color="textMuted">
                Expected
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                {deposit.expectedAmountPaise !== null
                  ? formatPaiseInr(deposit.expectedAmountPaise)
                  : 'Not set'}
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="caption" color="textMuted">
                Received
              </AppText>
              <AppText variant="bodyMedium" color="success" tabularNums>
                {formatPaiseInr(balance.receiptTotalPaise)}
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="caption" color="textMuted">
                Deducted
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                {formatPaiseInr(balance.deductionTotalPaise)}
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="caption" color="textMuted">
                Refunded
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                {formatPaiseInr(balance.refundTotalPaise)}
              </AppText>
            </View>
          </View>

          <AppButton
            label={
              canManageDeposits
                ? 'Manage Deposit & Transactions'
                : 'View Deposit Details (Read-Only)'
            }
            variant="outline"
            fullWidth
            onPress={() => router.push(buildDepositDetailRoute(deposit.id))}
          />
        </SurfaceCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.md,
  },
  card: {
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 160,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  metricCell: {
    minWidth: '45%',
    flex: 1,
    gap: Spacing.xxs,
  },
});
