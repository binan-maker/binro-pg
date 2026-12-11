import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AppButton,
  AppIcon,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import { formatStayLocationLabel } from '@/features/tenants/repository';
import type {
  TenantStayAvailabilityStatus,
  TenantStayRecord,
} from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';
import { formatIsoDateToIndian } from '@/utils/format';

import { resolveActivationBillingGuidance } from '../activation-guidance';
import { useAgreements } from '../agreement-context-core';
import type { AgreementBundle, PersistedRentAgreement } from '../types';
import {
  AgreementFormModal,
  type AgreementFormModalConfig,
} from './AgreementFormModal';
import {
  AgreementTermModal,
  type AgreementTermModalConfig,
} from './AgreementTermModal';
import { BillingScheduleModal } from './BillingScheduleModal';
import { EndAgreementModal } from './EndAgreementModal';

function getAgreementStatusBadge(status: PersistedRentAgreement['status']): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case 'active':
      return { label: 'ACTIVE', tone: 'success' };
    case 'draft':
      return { label: 'DRAFT', tone: 'info' };
    case 'ended':
      return { label: 'ENDED', tone: 'neutral' };
    case 'cancelled':
      return { label: 'CANCELLED', tone: 'warning' };
  }
}

export interface StayRentAgreementSectionProps {
  tenantId: string;
  tenantName: string;
  stays: readonly TenantStayRecord[];
  activeStay: TenantStayRecord | null;
  stayStatus: TenantStayAvailabilityStatus;
  canManageRentAgreements: boolean;
  initialAgreementSetupStayId?: string | null;
  onRefresh: () => void;
}

export function StayRentAgreementSection({
  tenantId,
  tenantName,
  stays,
  activeStay,
  stayStatus,
  canManageRentAgreements,
  initialAgreementSetupStayId,
  onRefresh,
}: StayRentAgreementSectionProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const {
    mutation,
    tenantAgreements,
    previewDatabaseSchedule,
    previewLocalSchedule,
    createAgreement,
    updateDraftAgreement,
    activateDraftAgreement,
    cancelDraftAgreement,
    endAgreement,
    addAgreementTerm,
    updateDraftTerm,
    generateBillingPeriods,
    clearActionError,
  } = useAgreements();

  const [formModalConfig, setFormModalConfig] =
    useState<AgreementFormModalConfig | null>(null);
  const [termModalConfig, setTermModalConfig] =
    useState<AgreementTermModalConfig | null>(null);
  const [endingBundle, setEndingBundle] = useState<AgreementBundle | null>(
    null
  );
  const [scheduleBundleId, setScheduleBundleId] = useState<string | null>(null);
  const [scheduleInitialTab, setScheduleInitialTab] = useState<
    'saved' | 'preview' | undefined
  >(undefined);
  const [pendingBillingGuideAgreementId, setPendingBillingGuideAgreementId] =
    useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    action: 'activate' | 'cancel';
    bundle: AgreementBundle;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const consumedSetupStayIdRef = useRef<string | null>(null);

  const isCurrentTenantLoaded = tenantAgreements.tenantId === tenantId;
  const bundles = useMemo(
    () => (isCurrentTenantLoaded ? tenantAgreements.bundles : []),
    [isCurrentTenantLoaded, tenantAgreements.bundles]
  );

  const staysById = new Map<string, TenantStayRecord>();
  for (const s of stays) {
    staysById.set(s.id, s);
  }

  const activeStayAgreements = useMemo(
    () =>
      activeStay
        ? bundles.filter((b) => b.agreement.stayId === activeStay.id)
        : [],
    [activeStay, bundles]
  );

  const activeStayHasLiveOrDraft = activeStayAgreements.some(
    (b) =>
      b.agreement.status === 'active' || b.agreement.status === 'draft'
  );

  const canCreateForActiveStay =
    canManageRentAgreements &&
    stayStatus === 'ready' &&
    activeStay !== null &&
    !activeStayHasLiveOrDraft;

  useEffect(() => {
    const requestedStayId = initialAgreementSetupStayId?.trim() ?? null;
    if (
      !requestedStayId ||
      consumedSetupStayIdRef.current === requestedStayId ||
      !canCreateForActiveStay ||
      !activeStay ||
      activeStay.id !== requestedStayId ||
      !isCurrentTenantLoaded ||
      tenantAgreements.loadStatus !== 'ready'
    ) {
      return;
    }

    consumedSetupStayIdRef.current = requestedStayId;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) {
        return;
      }
      clearActionError();
      setNotice(null);
      setFormModalConfig({
        mode: 'create',
        stay: activeStay,
        tenantName,
        existingStayAgreements: activeStayAgreements,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [
    initialAgreementSetupStayId,
    canCreateForActiveStay,
    activeStay,
    tenantName,
    activeStayAgreements,
    isCurrentTenantLoaded,
    tenantAgreements.loadStatus,
    clearActionError,
  ]);

  const isTransferredMissingAgreement =
    stayStatus === 'ready' &&
    activeStay !== null &&
    activeStay.previousStayId !== null &&
    !activeStayHasLiveOrDraft &&
    bundles.some((b) => b.agreement.stayId === activeStay.previousStayId);

  const activeScheduleBundle = scheduleBundleId
    ? bundles.find((b) => b.agreement.id === scheduleBundleId) ?? null
    : null;
  const activeScheduleStay = activeScheduleBundle
    ? staysById.get(activeScheduleBundle.agreement.stayId) ?? null
    : null;

  const pendingBillingGuideBundle = pendingBillingGuideAgreementId
    ? bundles.find(
        (b) => b.agreement.id === pendingBillingGuideAgreementId
      ) ?? null
    : null;
  const pendingBillingGuide = pendingBillingGuideBundle
    ? resolveActivationBillingGuidance({
        bundle: pendingBillingGuideBundle,
        canManageRentAgreements,
      })
    : null;

  const handleConfirmLifecycle = async () => {
    if (!pendingConfirm || mutation.isMutating) {
      return;
    }
    const target = pendingConfirm;
    setPendingConfirm(null);
    setNotice(null);
    clearActionError();

    if (target.action === 'activate') {
      const res = await activateDraftAgreement(target.bundle.agreement.id);
      if (res.ok) {
        const agrName =
          res.data.agreement.agreementNumber ?? 'Rent agreement';
        const guidance = resolveActivationBillingGuidance({
          bundle: res.data,
          canManageRentAgreements,
        });
        if (guidance.shouldPromptGeneration) {
          setPendingBillingGuideAgreementId(res.data.agreement.id);
          setNotice(
            res.reconciled
              ? `${agrName} activation confirmed after connection recovery. Review and generate billing periods next.`
              : `${agrName} activated. Review the next step below to generate billing periods.`
          );
        } else {
          setPendingBillingGuideAgreementId(null);
          setNotice(
            res.reconciled
              ? `${agrName} activation confirmed after connection recovery.`
              : `${agrName} activated.`
          );
        }
      }
      return;
    }

    const res = await cancelDraftAgreement(target.bundle.agreement.id);
    if (res.ok) {
      const agrName = res.data.agreement.agreementNumber ?? 'Draft agreement';
      setPendingBillingGuideAgreementId(null);
      setNotice(
        res.reconciled
          ? `${agrName} cancellation confirmed after connection recovery.`
          : `${agrName} cancelled.`
      );
    }
  };

  const renderLoadingOrError = () => {
    if (
      !isCurrentTenantLoaded ||
      tenantAgreements.loadStatus === 'idle' ||
      tenantAgreements.loadStatus === 'loading'
    ) {
      return (
        <LoadingState
          title="Loading rent agreements..."
          description="Fetching agreement terms and saved billing periods."
        />
      );
    }

    if (tenantAgreements.loadStatus === 'error') {
      return (
        <ErrorState
          title="Could Not Load Rent Agreements"
          message={
            tenantAgreements.loadError ??
            'Unable to fetch rent agreements right now.'
          }
          onRetry={onRefresh}
        />
      );
    }

    return null;
  };

  const loadingOrErrorNode = renderLoadingOrError();

  return (
    <View style={styles.root}>
      <SectionHeader
        title="Rent Agreements & Billing"
        subtitle={
          canManageRentAgreements
            ? 'Manage rent agreements, versioned terms, and billing periods'
            : 'Read-only rent terms and calculated billing periods'
        }
        actionLabel={canCreateForActiveStay ? 'New Agreement' : undefined}
        onActionPress={
          canCreateForActiveStay && activeStay
            ? () => {
                clearActionError();
                setNotice(null);
                setFormModalConfig({
                  mode: 'create',
                  stay: activeStay,
                  tenantName,
                  existingStayAgreements: activeStayAgreements,
                });
              }
            : undefined
        }
      />

      {!canManageRentAgreements ? (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              Signed in with read-only financial access. Only the active
              property owner can create agreements, add rent terms, or generate
              billing periods.
            </AppText>
            <StatusBadge label="Read-Only" tone="info" />
          </View>
        </SurfaceCard>
      ) : null}

      {notice ? (
        <SurfaceCard
          style={{
            ...styles.noticeBanner,
            backgroundColor: colors.successSurface,
            borderColor: colors.successBorder,
          }}>
          <AppIcon name="check" size="sm" color={colors.success} />
          <AppText variant="caption" color="success" style={styles.flex}>
            {notice}
          </AppText>
        </SurfaceCard>
      ) : null}

      {mutation.actionError ? (
        <SurfaceCard
          style={{
            ...styles.noticeBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <AppText variant="caption" color="error" style={styles.flex}>
            {mutation.actionError}
          </AppText>
          <AppButton
            label="Dismiss"
            size="sm"
            variant="ghost"
            onPress={clearActionError}
          />
        </SurfaceCard>
      ) : null}

      {isTransferredMissingAgreement ? (
        <SurfaceCard
          style={{
            ...styles.guidedBanner,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.bannerTopRow}>
            <AppIcon name="info" size="sm" color={colors.warning} />
            <View style={styles.noticeContent}>
              <AppText variant="label" color="warning">
                Transferred Stay Has No Rent Agreement Yet
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Bed transfers end the prior agreement cleanly and never
                auto-clone rent terms onto the new stay.
                {canManageRentAgreements
                  ? ' Create a new agreement for the current active stay if needed.'
                  : ' Only the property owner can create a new agreement.'}
              </AppText>
            </View>
          </View>
          {canCreateForActiveStay && activeStay ? (
            <AppButton
              label="Create Rent Agreement"
              size="sm"
              variant="primary"
              leadingIcon="add"
              onPress={() => {
                clearActionError();
                setNotice(null);
                setFormModalConfig({
                  mode: 'create',
                  stay: activeStay,
                  tenantName,
                  existingStayAgreements: activeStayAgreements,
                });
              }}
            />
          ) : null}
        </SurfaceCard>
      ) : null}

      {pendingBillingGuideBundle &&
      pendingBillingGuide &&
      pendingBillingGuide.shouldPromptGeneration ? (
        <SurfaceCard
          style={{
            ...styles.guidedBanner,
            backgroundColor: colors.infoSurface,
            borderColor: colors.infoBorder,
          }}>
          <View style={styles.bannerTopRow}>
            <AppIcon name="schedule" size="sm" color={colors.info} />
            <View style={styles.noticeContent}>
              <AppText variant="label" color="info">
                {pendingBillingGuide.title}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {pendingBillingGuide.description}
              </AppText>
            </View>
          </View>
          <View style={styles.guidedActionsRow}>
            <AppButton
              label="Preview & Generate Periods"
              size="sm"
              variant="primary"
              leadingIcon="payments"
              onPress={() => {
                clearActionError();
                setScheduleInitialTab('preview');
                setScheduleBundleId(pendingBillingGuideBundle.agreement.id);
              }}
              style={styles.actionBtn}
            />
            <AppButton
              label="Not Now"
              size="sm"
              variant="outline"
              onPress={() => setPendingBillingGuideAgreementId(null)}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {loadingOrErrorNode ? (
        loadingOrErrorNode
      ) : bundles.length === 0 ? (
        <EmptyState
          icon="rupee"
          title="No Rent Agreements Yet"
          description={
            canCreateForActiveStay
              ? 'Create a monthly or daily rent agreement for the current active stay to track rent terms and billing periods.'
              : activeStay === null
                ? 'This resident has no active stay. Closed stays do not accept new active agreements.'
                : 'No rent agreements have been created for this resident yet.'
          }
          actionLabel={
            canCreateForActiveStay ? 'Create Rent Agreement' : undefined
          }
          onActionPress={
            canCreateForActiveStay && activeStay
              ? () => {
                  clearActionError();
                  setNotice(null);
                  setFormModalConfig({
                    mode: 'create',
                    stay: activeStay,
                    tenantName,
                    existingStayAgreements: activeStayAgreements,
                  });
                }
              : undefined
          }
        />
      ) : (
        <View style={styles.cardStack}>
          {bundles.map((bundle) => {
            const agreement = bundle.agreement;
            const badge = getAgreementStatusBadge(agreement.status);
            const linkedStay = staysById.get(agreement.stayId) ?? null;
            const currentTerm =
              bundle.terms[bundle.terms.length - 1] ?? null;

            const isDraft = agreement.status === 'draft';
            const isActive = agreement.status === 'active';
            const canActivate =
              canManageRentAgreements &&
              isDraft &&
              linkedStay?.status === 'active' &&
              bundle.terms.some((t) => t.effectiveFrom === agreement.startDate);

            return (
              <SurfaceCard
                key={agreement.id}
                style={
                  isActive
                    ? {
                        ...styles.agreementCard,
                        borderColor: colors.successBorder,
                      }
                    : styles.agreementCard
                }>
                <View style={styles.cardHeader}>
                  <View style={styles.cardTitleBlock}>
                    <AppText variant="subheading" color="textPrimary">
                      {agreement.agreementNumber ??
                        `AGR-${agreement.id.slice(0, 8).toUpperCase()}`}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {agreement.billingCycle === 'monthly'
                        ? `Monthly · Due Day ${agreement.dueDay}`
                        : 'Daily · Due at Period Start'}
                      {linkedStay?.location
                        ? ` · ${formatStayLocationLabel(linkedStay.location)}`
                        : ''}
                    </AppText>
                  </View>
                  <StatusBadge label={badge.label} tone={badge.tone} />
                </View>

                <View
                  style={[
                    styles.metaBox,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.border,
                    },
                  ]}>
                  <View style={styles.metaRow}>
                    <AppText variant="caption" color="textSecondary">
                      Start (Inclusive):{' '}
                      {formatIsoDateToIndian(agreement.startDate)}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      End (Exclusive):{' '}
                      {agreement.endDate
                        ? formatIsoDateToIndian(agreement.endDate)
                        : 'Open-ended'}
                    </AppText>
                  </View>

                  <View style={styles.rowBetween}>
                    <View style={styles.flex}>
                      <AppText variant="caption" color="textSecondary">
                        Current Rate
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                        {currentTerm
                          ? `${formatPaiseInr(currentTerm.rentAmountPaise)} / ${agreement.billingCycle === 'monthly' ? 'month' : 'day'}`
                          : 'No rate defined'}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.amountCol,
                        layout.isSmallPhone && styles.amountColSmall,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Saved Calculated Rent
                      </AppText>
                      <AppText variant="subheading" color="primary" tabularNums>
                        {formatPaiseInr(
                          bundle.billingSummary.totalCalculatedPaise
                        )}
                      </AppText>
                    </View>
                  </View>

                  <AppText variant="caption" color="textMuted">
                    {bundle.billingSummary.calculatedPeriodCount > 0
                      ? `${bundle.billingSummary.calculatedPeriodCount} saved billing period${bundle.billingSummary.calculatedPeriodCount === 1 ? '' : 's'} (${bundle.billingSummary.totalOccupiedDays} chargeable days)`
                      : isDraft
                        ? 'Draft agreement — no persisted billing periods yet.'
                        : 'No billing periods persisted yet. Open Billing & Schedule to generate.'}
                  </AppText>
                </View>

                {agreement.notes ? (
                  <AppText variant="caption" color="textMuted">
                    Notes: {agreement.notes}
                  </AppText>
                ) : null}

                <View style={styles.termsSection}>
                  <AppText variant="label" color="textSecondary">
                    Versioned Rent Terms ({bundle.terms.length})
                  </AppText>
                  <SurfaceCard padded={false}>
                    {bundle.terms.map((term, index) => (
                      <ListRow
                        key={term.id}
                        title={formatPaiseInr(term.rentAmountPaise)}
                        subtitle={`Effective from ${formatIsoDateToIndian(term.effectiveFrom)}${term.notes ? ` · ${term.notes}` : ''}`}
                        leadingIcon="rupee"
                        trailingAccessory={
                          canManageRentAgreements && isDraft ? (
                            <AppButton
                              label="Edit"
                              size="sm"
                              variant="outline"
                              disabled={mutation.isMutating}
                              onPress={() => {
                                clearActionError();
                                setNotice(null);
                                setTermModalConfig({
                                  mode: 'edit_draft',
                                  bundle,
                                  term,
                                });
                              }}
                            />
                          ) : (
                            <StatusBadge label={`v${index + 1}`} tone="neutral" />
                          )
                        }
                        showDivider={index < bundle.terms.length - 1}
                      />
                    ))}
                  </SurfaceCard>
                </View>

                <View
                  style={[
                    styles.actionsRow,
                    { borderTopColor: colors.divider },
                  ]}>
                  <AppButton
                    label={
                      isActive || agreement.status === 'ended'
                        ? bundle.billingSummary.calculatedPeriodCount === 0 &&
                          canManageRentAgreements &&
                          agreement.endDate !== agreement.startDate
                          ? 'Generate Billing Periods'
                          : 'Billing & Schedule'
                        : 'Preview Schedule'
                    }
                    size="sm"
                    variant={isActive ? 'primary' : 'outline'}
                    onPress={() => {
                      clearActionError();
                      setScheduleInitialTab(
                        bundle.billingSummary.calculatedPeriodCount === 0
                          ? 'preview'
                          : 'saved'
                      );
                      setScheduleBundleId(agreement.id);
                    }}
                    style={styles.actionBtn}
                  />

                  {canManageRentAgreements && isDraft ? (
                    <>
                      <AppButton
                        label="Edit Draft"
                        size="sm"
                        variant="outline"
                        disabled={mutation.isMutating}
                        onPress={() => {
                          clearActionError();
                          setNotice(null);
                          setFormModalConfig({
                            mode: 'edit_draft',
                            bundle,
                            stay: linkedStay,
                            tenantName,
                          });
                        }}
                        style={styles.actionBtn}
                      />
                      <AppButton
                        label="Add Term"
                        size="sm"
                        variant="outline"
                        disabled={mutation.isMutating}
                        onPress={() => {
                          clearActionError();
                          setNotice(null);
                          setTermModalConfig({ mode: 'add', bundle });
                        }}
                        style={styles.actionBtn}
                      />
                      {canActivate ? (
                        <AppButton
                          label="Activate"
                          size="sm"
                          variant="primary"
                          disabled={mutation.isMutating}
                          onPress={() =>
                            setPendingConfirm({ action: 'activate', bundle })
                          }
                          style={styles.actionBtn}
                        />
                      ) : null}
                      <AppButton
                        label="Cancel Draft"
                        size="sm"
                        variant="danger"
                        disabled={mutation.isMutating}
                        onPress={() =>
                          setPendingConfirm({ action: 'cancel', bundle })
                        }
                        style={styles.actionBtn}
                      />
                    </>
                  ) : null}

                  {canManageRentAgreements && isActive ? (
                    <>
                      <AppButton
                        label="Add Rent Term"
                        size="sm"
                        variant="outline"
                        disabled={mutation.isMutating}
                        onPress={() => {
                          clearActionError();
                          setNotice(null);
                          setTermModalConfig({ mode: 'add', bundle });
                        }}
                        style={styles.actionBtn}
                      />
                      <AppButton
                        label="End Agreement"
                        size="sm"
                        variant="danger"
                        disabled={mutation.isMutating}
                        onPress={() => {
                          clearActionError();
                          setNotice(null);
                          setEndingBundle(bundle);
                        }}
                        style={styles.actionBtn}
                      />
                    </>
                  ) : null}
                </View>
              </SurfaceCard>
            );
          })}
        </View>
      )}

      <AgreementFormModal
        visible={formModalConfig !== null}
        config={formModalConfig}
        onClose={() => setFormModalConfig(null)}
        onCreateAgreement={createAgreement}
        onUpdateDraftAgreement={updateDraftAgreement}
        onSuccess={(msg) => setNotice(msg)}
      />

      <AgreementTermModal
        visible={termModalConfig !== null}
        config={termModalConfig}
        onClose={() => setTermModalConfig(null)}
        onAddTerm={addAgreementTerm}
        onUpdateDraftTerm={updateDraftTerm}
        onSuccess={(msg) => setNotice(msg)}
      />

      <EndAgreementModal
        visible={endingBundle !== null}
        bundle={endingBundle}
        stay={
          endingBundle
            ? staysById.get(endingBundle.agreement.stayId) ?? null
            : null
        }
        onClose={() => setEndingBundle(null)}
        onEndAgreement={endAgreement}
        onEnded={(msg) => setNotice(msg)}
      />

      <BillingScheduleModal
        visible={activeScheduleBundle !== null}
        bundle={activeScheduleBundle}
        stayCheckOutDate={activeScheduleStay?.checkOutDate ?? null}
        canManageRentAgreements={canManageRentAgreements}
        initialTab={scheduleInitialTab}
        onClose={() => {
          setScheduleBundleId(null);
          setScheduleInitialTab(undefined);
        }}
        onPreviewDatabaseSchedule={previewDatabaseSchedule}
        onPreviewLocalSchedule={previewLocalSchedule}
        onGenerateBillingPeriods={generateBillingPeriods}
        onGenerated={(msg) => {
          setPendingBillingGuideAgreementId(null);
          setNotice(msg);
        }}
      />

      <ConfirmDialog
        visible={pendingConfirm !== null}
        destructive={pendingConfirm?.action === 'cancel'}
        icon={pendingConfirm?.action === 'cancel' ? 'warning' : 'check'}
        title={
          pendingConfirm?.action === 'activate'
            ? 'Activate Rent Agreement?'
            : 'Cancel Draft Agreement?'
        }
        message={
          pendingConfirm?.action === 'activate'
            ? 'Activating locks the billing cycle, start date, due day, and agreement number. Future rate changes require adding a new versioned term.'
            : 'Cancelling a draft agreement makes it permanently immutable and generates zero billing periods.'
        }
        confirmLabel={
          pendingConfirm?.action === 'activate' ? 'Activate' : 'Cancel Draft'
        }
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          void handleConfirmLifecycle();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 140,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  guidedBanner: {
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  guidedActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  noticeContent: {
    flex: 1,
    gap: Spacing.xxs,
  },
  cardStack: {
    gap: Spacing.md,
  },
  agreementCard: {
    gap: Spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  cardTitleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  metaBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: Spacing.xxs,
  },
  amountColSmall: {
    alignItems: 'flex-start',
  },
  termsSection: {
    gap: Spacing.xs,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    paddingTop: Spacing.sm,
    borderTopWidth: LayoutConstants.borderWidth,
  },
  actionBtn: {
    flexGrow: 1,
    minWidth: 120,
  },
});
