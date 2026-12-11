import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  StayRentAgreementSection,
  useAgreements,
} from '@/features/agreements';
import { StayDepositSection, useDeposits } from '@/features/deposits';
import {
  StayPaymentsSection,
  advanceFocusRecoveryOnFocus,
  usePayments,
} from '@/features/payments';
import {
  StayCheckoutModal,
  StayNotesModal,
  normalizeRouteUuidParam,
  useStays,
} from '@/features/stays';
import {
  TenantActionErrorBanner,
  TenantFormModal,
  type TenantFormModalConfig,
  TenantStayStatusBanner,
  formatStayLocationLabel,
  formatTenantPhoneDisplay,
  getStayRecordStatusBadgeConfig,
  useTenants,
  validateTenantArchivePrecondition,
} from '@/features/tenants';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildAllocateStayRoute,
  buildDepositDetailRoute,
  buildTransferStayRoute,
} from '@/types/navigation';
import { formatIndianDate, formatIsoDateToIndian } from '@/utils/format';

export default function TenantDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{
    tenantId?: string | string[];
    openAgreementSetupForStayId?: string | string[];
  }>();
  const tenantId = Array.isArray(params.tenantId)
    ? params.tenantId[0] ?? ''
    : params.tenantId ?? '';
  const setupStayParam = normalizeRouteUuidParam(
    params.openAgreementSetupForStayId
  );

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    detail,
    isMutating,
    actionError,
    loadTenantDetail,
    refreshTenantDetail,
    clearTenantDetail,
    updateTenant,
    setTenantStatus,
    clearActionError,
  } = useTenants();
  const {
    isMutating: isStayMutating,
    loadStayFinancialPrecheck,
    vacateStay,
    updateActiveStayNotes,
    clearActionError: clearStayActionError,
  } = useStays();

  const {
    loadTenantAgreements,
    refreshTenantAgreements,
    clearTenantAgreements,
  } = useAgreements();
  const { refreshStayPayments, clearStayPayments } = usePayments();
  const { refreshStayDeposit, clearStayDeposit } = useDeposits();

  const [formConfig, setFormConfig] = useState<TenantFormModalConfig | null>(
    null
  );
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<
    'archived' | 'active' | null
  >(null);
  const [isNotesModalVisible, setIsNotesModalVisible] = useState(false);
  const [isCheckoutModalVisible, setIsCheckoutModalVisible] = useState(false);
  const [stayNotice, setStayNotice] = useState<string | null>(null);
  const [paymentFocusNonce, setPaymentFocusNonce] = useState(0);
  const [selectedStayIdForSections, setSelectedStayIdForSections] = useState<
    string | null
  >(null);
  const selectedPaymentStayIdRef = useRef<string | null>(null);
  const wasBlurredRef = useRef(false);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

  useEffect(() => {
    if (!hasAccess || !activePropertyId) {
      return;
    }
    wasBlurredRef.current = false;
    void loadTenantDetail(tenantId);
    void loadTenantAgreements(tenantId);
    return () => {
      setIsNotesModalVisible(false);
      setIsCheckoutModalVisible(false);
      setStayNotice(null);
      clearTenantDetail();
      clearTenantAgreements();
      clearStayPayments();
      clearStayDeposit();
    };
  }, [
    hasAccess,
    activePropertyId,
    tenantId,
    loadTenantDetail,
    clearTenantDetail,
    loadTenantAgreements,
    clearTenantAgreements,
    clearStayPayments,
    clearStayDeposit,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current) {
        wasBlurredRef.current = false;
        setPaymentFocusNonce(
          (prev) => advanceFocusRecoveryOnFocus(true, prev).nextNonce
        );
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [])
  );

  const staySyncSignature =
    detail.stayStatus === 'ready'
      ? `${detail.activeStay?.id ?? 'none'}:${detail.stays.length}:${detail.stays[0]?.status ?? 'none'}:${detail.stays[0]?.checkOutDate ?? 'open'}`
      : 'not-ready';

  useEffect(() => {
    if (
      !hasAccess ||
      !activePropertyId ||
      detail.stayStatus !== 'ready' ||
      !tenantId
    ) {
      return;
    }
    void loadTenantAgreements(tenantId);
  }, [
    hasAccess,
    activePropertyId,
    detail.stayStatus,
    staySyncSignature,
    tenantId,
    loadTenantAgreements,
  ]);

  const handleSelectedPaymentStayChange = useCallback(
    (stayId: string | null) => {
      selectedPaymentStayIdRef.current = stayId;
      setSelectedStayIdForSections(stayId);
    },
    []
  );

  const handleRefreshAll = useCallback(() => {
    const fallbackStayId =
      selectedPaymentStayIdRef.current ??
      detail.activeStay?.id ??
      detail.stays[0]?.id ??
      null;
    void refreshTenantDetail();
    void refreshTenantAgreements();
    if (tenantId) {
      void refreshStayPayments({
        tenantId,
        stayId: fallbackStayId,
      });
    } else {
      void refreshStayPayments();
    }
    void refreshStayDeposit();
  }, [
    detail.activeStay?.id,
    detail.stays,
    tenantId,
    refreshTenantDetail,
    refreshTenantAgreements,
    refreshStayPayments,
    refreshStayDeposit,
  ]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(APP_ROUTES.TENANTS);
    }
  };

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Tenant"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming your active property permissions."
        />
      </ScreenContainer>
    );
  }

  const canManage = permissions.canManageTenants;
  const isCombinedMutating = isMutating || isStayMutating;
  const isInitialLoading =
    detail.loadStatus === 'idle' ||
    detail.loadStatus === 'loading' ||
    detail.tenantId !== tenantId;
  const tenant = detail.tenant;

  const archivePrecondition = validateTenantArchivePrecondition({
    stayStatus: detail.stayStatus,
    activeStay: detail.activeStay,
  });

  const handleConfirmStatusChange = async () => {
    if (!tenant || !confirmStatusTarget || isCombinedMutating) {
      return;
    }
    const nextStatus = confirmStatusTarget;
    setConfirmStatusTarget(null);
    await setTenantStatus(tenant.id, nextStatus);
  };

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={detail.isRefreshing}
          onRefresh={handleRefreshAll}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title={tenant ? tenant.fullName : 'Tenant Profile'}
          subtitle={`${activeProperty.name} · Resident profile`}
          showBack
          onBackPress={handleBack}
          rightAction={
            tenant ? (
              <StatusBadge
                label={tenant.status === 'archived' ? 'Archived' : 'Active'}
                tone={tenant.status === 'archived' ? 'neutral' : 'success'}
              />
            ) : undefined
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading tenant profile..."
          description="Fetching resident details and stay history."
        />
      ) : detail.loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Tenant"
          message={
            detail.loadError ||
            'Unable to fetch this resident profile right now.'
          }
          onRetry={() => {
            void refreshTenantDetail();
          }}
        />
      ) : detail.loadStatus === 'not_found' || !tenant ? (
        <EmptyState
          icon="person"
          title="Tenant Not Found"
          description="This tenant profile does not exist in the currently selected property."
          actionLabel="Back to Tenants"
          onActionPress={() => router.replace(APP_ROUTES.TENANTS)}
        />
      ) : (
        <>
          <TenantActionErrorBanner
            message={actionError}
            onDismiss={clearActionError}
          />

          <SurfaceCard style={styles.profileCard}>
            <View style={styles.profileHeader}>
              <View
                style={[
                  styles.avatarWell,
                  {
                    backgroundColor:
                      tenant.status === 'archived'
                        ? colors.surfaceSubtle
                        : colors.primarySurface,
                  },
                ]}>
                <AppIcon
                  name="person"
                  size="lg"
                  color={
                    tenant.status === 'archived'
                      ? colors.textSecondary
                      : colors.primary
                  }
                />
              </View>
              <View style={styles.profileHeaderText}>
                <AppText variant="heading" color="textPrimary">
                  {tenant.fullName}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Added {formatIndianDate(tenant.createdAt)} · Updated{' '}
                  {formatIndianDate(tenant.updatedAt)}
                </AppText>
              </View>
            </View>

            <View
              style={[
                styles.detailsDivider,
                { borderTopColor: colors.divider },
              ]}
            />

            <View style={styles.detailGrid}>
              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Primary Mobile
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {formatTenantPhoneDisplay(tenant.phoneE164)}
                </AppText>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Alternate Mobile
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {formatTenantPhoneDisplay(tenant.alternatePhoneE164)}
                </AppText>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Emergency Contact Name
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {tenant.emergencyContactName ?? 'Not provided'}
                </AppText>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Emergency Contact Phone
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {formatTenantPhoneDisplay(tenant.emergencyContactPhoneE164)}
                </AppText>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Operational Notes
                </AppText>
                <AppText variant="body" color="textPrimary">
                  {tenant.notes ?? 'No notes added.'}
                </AppText>
              </View>
            </View>

            {canManage ? (
              <View
                style={[
                  styles.cardFooter,
                  {
                    borderTopColor: colors.divider,
                  },
                ]}>
                <AppButton
                  label="Edit Profile"
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  onPress={() => {
                    clearActionError();
                    setFormConfig({ mode: 'edit', tenant });
                  }}
                  style={styles.footerButton}
                />

                {tenant.status === 'active' ? (
                  <AppButton
                    label="Archive Tenant"
                    variant="ghost"
                    size="sm"
                    disabled={isMutating || !archivePrecondition.ok}
                    onPress={() => {
                      clearActionError();
                      setConfirmStatusTarget('archived');
                    }}
                    style={styles.footerButton}
                  />
                ) : (
                  <AppButton
                    label="Reactivate Tenant"
                    variant="secondary"
                    size="sm"
                    disabled={isMutating}
                    onPress={() => {
                      clearActionError();
                      setConfirmStatusTarget('active');
                    }}
                    style={styles.footerButton}
                  />
                )}
              </View>
            ) : null}

            {tenant.status === 'active' && !archivePrecondition.ok ? (
              <View
                style={[
                  styles.archiveHint,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppIcon name="info" size="sm" color={colors.textSecondary} />
                <AppText
                  variant="caption"
                  color="textSecondary"
                  style={styles.flexText}>
                  {archivePrecondition.error}
                </AppText>
              </View>
            ) : null}
          </SurfaceCard>

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Active Stay & History"
              subtitle={
                detail.stayStatus === 'ready'
                  ? detail.stays.length === 0
                    ? 'No stays recorded for this resident'
                    : `${detail.stays.length} stay record${detail.stays.length === 1 ? '' : 's'}`
                  : 'Verifying stay allocations'
              }
              actionLabel={
                canManage &&
                detail.stayStatus === 'ready' &&
                !detail.activeStay &&
                tenant.status === 'active'
                  ? 'Allocate Bed'
                  : undefined
              }
              onActionPress={
                canManage &&
                detail.stayStatus === 'ready' &&
                !detail.activeStay &&
                tenant.status === 'active'
                  ? () =>
                      router.push(
                        buildAllocateStayRoute({ tenantId: tenant.id })
                      )
                  : undefined
              }
            />

            {stayNotice ? (
              <SurfaceCard
                style={{
                  ...styles.noticeBanner,
                  backgroundColor: colors.successSurface,
                  borderColor: colors.successBorder,
                }}>
                <AppIcon name="check" size="sm" color={colors.success} />
                <AppText
                  variant="caption"
                  color="success"
                  style={styles.flexText}>
                  {stayNotice}
                </AppText>
              </SurfaceCard>
            ) : null}

            {detail.stayStatus !== 'ready' ? (
              <TenantStayStatusBanner
                stayStatus={detail.stayStatus}
                stayError={detail.stayError}
                isRetrying={detail.isRefreshing}
                onRetry={() => {
                  void refreshTenantDetail();
                }}
              />
            ) : detail.stays.length === 0 ? (
              <EmptyState
                icon="bed"
                title="No Stays Recorded"
                description={
                  canManage && tenant.status === 'active'
                    ? 'Assign a vacant bed in this property to start this resident stay.'
                    : 'This resident profile does not have any active or past stay records in this property yet.'
                }
                actionLabel={
                  canManage && tenant.status === 'active'
                    ? 'Allocate Bed'
                    : undefined
                }
                onActionPress={
                  canManage && tenant.status === 'active'
                    ? () =>
                        router.push(
                          buildAllocateStayRoute({ tenantId: tenant.id })
                        )
                    : undefined
                }
              />
            ) : (
              <View style={styles.listStack}>
                {detail.stays.map((stay) => {
                  const badge = getStayRecordStatusBadgeConfig(stay.status);
                  const isCurrent = stay.status === 'active';

                  return (
                    <SurfaceCard
                      key={stay.id}
                      style={
                        isCurrent
                          ? {
                              ...styles.stayCard,
                              borderColor: colors.successBorder,
                            }
                          : styles.stayCard
                      }>
                      <View style={styles.stayHeader}>
                        <View style={styles.stayTitleBlock}>
                          <AppText variant="subheading" color="textPrimary">
                            {stay.location
                              ? `Room ${stay.location.roomLabel} · ${stay.location.bedLabel}`
                              : 'Assigned Bed'}
                          </AppText>
                          {stay.location ? (
                            <AppText variant="caption" color="textSecondary">
                              {formatStayLocationLabel(stay.location)}
                            </AppText>
                          ) : null}
                        </View>
                        <StatusBadge label={badge.label} tone={badge.tone} />
                      </View>

                      <View style={styles.stayDatesRow}>
                        <AppText variant="caption" color="textSecondary">
                          Check-in: {formatIsoDateToIndian(stay.checkInDate)}
                        </AppText>
                        {stay.checkOutDate ? (
                          <AppText variant="caption" color="textSecondary">
                            · Check-out:{' '}
                            {formatIsoDateToIndian(stay.checkOutDate)}
                          </AppText>
                        ) : (
                          <AppText variant="caption" color="success">
                            · Currently checked in
                          </AppText>
                        )}
                      </View>

                      {stay.notes ? (
                        <AppText variant="caption" color="textMuted">
                          Stay note: {stay.notes}
                        </AppText>
                      ) : null}

                      {isCurrent && canManage ? (
                        <View
                          style={[
                            styles.stayActionsRow,
                            { borderTopColor: colors.divider },
                          ]}>
                          <AppButton
                            label="Transfer Bed"
                            variant="primary"
                            size="sm"
                            disabled={isCombinedMutating}
                            onPress={() =>
                              router.push(buildTransferStayRoute(stay.id))
                            }
                            style={styles.stayActionBtn}
                          />
                          <AppButton
                            label="Edit Notes"
                            variant="outline"
                            size="sm"
                            disabled={isCombinedMutating}
                            onPress={() => {
                              clearStayActionError();
                              setStayNotice(null);
                              setIsNotesModalVisible(true);
                            }}
                            style={styles.stayActionBtn}
                          />
                          <AppButton
                            label="Check Out"
                            variant="danger"
                            size="sm"
                            disabled={isCombinedMutating}
                            onPress={() => {
                              clearStayActionError();
                              setStayNotice(null);
                              setIsCheckoutModalVisible(true);
                            }}
                            style={styles.stayActionBtn}
                          />
                        </View>
                      ) : null}
                    </SurfaceCard>
                  );
                })}
              </View>
            )}
          </View>

          <StayRentAgreementSection
            tenantId={tenant.id}
            tenantName={tenant.fullName}
            stays={detail.stays}
            activeStay={detail.activeStay}
            stayStatus={detail.stayStatus}
            canManageRentAgreements={permissions.canManageRentAgreements}
            initialAgreementSetupStayId={
              setupStayParam.valid ? setupStayParam.value : null
            }
            onRefresh={handleRefreshAll}
          />

          <StayPaymentsSection
            tenantId={tenant.id}
            tenantName={tenant.fullName}
            stays={detail.stays}
            activeStay={detail.activeStay}
            stayStatus={detail.stayStatus}
            canViewPayments={permissions.canViewPayments}
            canManagePayments={permissions.canManagePayments}
            focusNonce={paymentFocusNonce}
            onSelectedStayChange={handleSelectedPaymentStayChange}
            onRefreshParent={() => {
              void refreshTenantDetail();
              void refreshTenantAgreements();
            }}
          />

          <StayDepositSection
            tenantId={tenant.id}
            tenantName={tenant.fullName}
            stays={detail.stays}
            activeStay={detail.activeStay}
            selectedStayId={selectedStayIdForSections}
            stayStatus={detail.stayStatus}
            canViewDeposits={permissions.canViewDeposits}
            canManageDeposits={permissions.canManageDeposits}
            focusNonce={paymentFocusNonce}
          />
        </>
      )}

      <TenantFormModal
        visible={formConfig !== null}
        config={formConfig}
        onClose={() => setFormConfig(null)}
        onCreateTenant={async () => ({
          ok: false,
          error: 'Create action is not available on the detail screen.',
          category: 'unknown',
        })}
        onUpdateTenant={updateTenant}
      />

      <ConfirmDialog
        visible={confirmStatusTarget !== null && tenant !== null}
        destructive={confirmStatusTarget === 'archived'}
        icon={confirmStatusTarget === 'archived' ? 'warning' : 'check'}
        title={
          confirmStatusTarget === 'archived'
            ? `Archive "${tenant?.fullName ?? ''}"?`
            : `Reactivate "${tenant?.fullName ?? ''}"?`
        }
        message={
          confirmStatusTarget === 'archived'
            ? 'Archiving preserves all historical stay records and keeps this resident out of active lists. Tenants with an active stay cannot be archived.'
            : 'Reactivating restores this resident profile to the active tenant list while keeping their past stay history intact.'
        }
        confirmLabel={
          confirmStatusTarget === 'archived' ? 'Archive' : 'Reactivate'
        }
        onCancel={() => setConfirmStatusTarget(null)}
        onConfirm={() => {
          void handleConfirmStatusChange();
        }}
      />

      <StayNotesModal
        visible={isNotesModalVisible}
        stay={detail.activeStay}
        onClose={() => setIsNotesModalVisible(false)}
        onSaveNotes={updateActiveStayNotes}
        onSaved={(reconciled) => {
          setStayNotice(
            reconciled
              ? 'Active stay notes confirmed after connection recovery.'
              : 'Active stay notes updated.'
          );
        }}
      />

      <StayCheckoutModal
        visible={isCheckoutModalVisible}
        tenantName={tenant?.fullName ?? 'Resident'}
        stay={detail.activeStay}
        canManagePayments={permissions.canManagePayments}
        onClose={() => setIsCheckoutModalVisible(false)}
        onLoadPrecheck={loadStayFinancialPrecheck}
        onVacateStay={vacateStay}
        onInspectDeposit={(depositId) =>
          router.push(buildDepositDetailRoute(depositId))
        }
        onCheckedOut={(closedStay, reconciled) => {
          setStayNotice(
            reconciled
              ? `Stay checkout confirmed for ${formatIsoDateToIndian(closedStay.checkOutDate ?? '')}.`
              : `Resident checked out on ${formatIsoDateToIndian(closedStay.checkOutDate ?? '')}.`
          );
          void refreshTenantAgreements();
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  profileCard: {
    gap: Spacing.md,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatarWell: {
    width: 52,
    height: 52,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileHeaderText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  detailsDivider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  detailGrid: {
    gap: Spacing.md,
  },
  detailRow: {
    gap: Spacing.xxs,
  },
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: LayoutConstants.borderWidth,
  },
  footerButton: {
    flexGrow: 1,
    minWidth: 120,
  },
  archiveHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  flexText: {
    flex: 1,
  },
  sectionBlock: {
    gap: Spacing.md,
  },
  listStack: {
    gap: Spacing.md,
  },
  stayCard: {
    gap: Spacing.xs,
  },
  stayHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  stayTitleBlock: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  stayDatesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  stayActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: LayoutConstants.borderWidth,
  },
  stayActionBtn: {
    flexGrow: 1,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
});
