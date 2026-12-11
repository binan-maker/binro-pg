import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import {
  AppButton,
  AppIcon,
  AppText,
  EmptyState,
  ErrorState,
  ListRow,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  compareSchedulePreviewToPersisted,
  formatPaiseInr,
} from '@/features/financial';
import { addDaysIso, getNextMonthStartIso } from '@/features/rent/dates';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import type { GeneratePeriodsMutationResult } from '../agreement-controller';
import type {
  AgreementActionResult,
  AgreementBundle,
  DatabaseSchedulePreviewRow,
  GenerateBillingPeriodsInput,
} from '../types';
import { validateGenerateBillingPeriodsInput } from '../validation';
import { AgreementDateField } from './AgreementDateField';

export interface BillingScheduleModalProps {
  visible: boolean;
  bundle: AgreementBundle | null;
  stayCheckOutDate: string | null;
  canManageRentAgreements: boolean;
  initialTab?: 'saved' | 'preview';
  onClose: () => void;
  onPreviewDatabaseSchedule: (
    agreementId: string,
    throughDateExclusive: string
  ) => Promise<AgreementActionResult<DatabaseSchedulePreviewRow[]>>;
  onPreviewLocalSchedule: (
    bundle: AgreementBundle,
    throughDateExclusive: string,
    stayCheckOutDate?: string | null
  ) => AgreementActionResult<DatabaseSchedulePreviewRow[]>;
  onGenerateBillingPeriods: (
    input: GenerateBillingPeriodsInput
  ) => Promise<AgreementActionResult<GeneratePeriodsMutationResult>>;
  onGenerated?: (message: string) => void;
}

function getDefaultThroughDate(
  bundle: AgreementBundle,
  todayIst: string
): string {
  if (bundle.agreement.endDate) {
    return bundle.agreement.endDate;
  }
  return getNextMonthStartIso(todayIst);
}

interface BillingScheduleModalContentProps {
  bundle: AgreementBundle;
  stayCheckOutDate: string | null;
  canManageRentAgreements: boolean;
  initialTab?: 'saved' | 'preview';
  onClose: () => void;
  onPreviewDatabaseSchedule: BillingScheduleModalProps['onPreviewDatabaseSchedule'];
  onPreviewLocalSchedule: BillingScheduleModalProps['onPreviewLocalSchedule'];
  onGenerateBillingPeriods: BillingScheduleModalProps['onGenerateBillingPeriods'];
  onGenerated?: BillingScheduleModalProps['onGenerated'];
}

function BillingScheduleModalContent({
  bundle,
  stayCheckOutDate,
  canManageRentAgreements,
  initialTab,
  onClose,
  onPreviewDatabaseSchedule,
  onPreviewLocalSchedule,
  onGenerateBillingPeriods,
  onGenerated,
}: BillingScheduleModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const todayIst = getTodayIndianIsoDate();
  const endOfCurrentMonthExclusive = getNextMonthStartIso(todayIst);
  const throughTodayExclusive = addDaysIso(todayIst, 1);

  const agreement = bundle.agreement;
  const canGenerate =
    canManageRentAgreements &&
    (agreement.status === 'active' || agreement.status === 'ended');

  const [activeTab, setActiveTab] = useState<'saved' | 'preview'>(
    initialTab ??
      (bundle.billingSummary.calculatedPeriodCount > 0 ? 'saved' : 'preview')
  );
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [throughDateInput, setThroughDateInput] = useState(() =>
    getDefaultThroughDate(bundle, todayIst)
  );
  const [dateError, setDateError] = useState<string | undefined>(undefined);

  const [dbPreviewRows, setDbPreviewRows] = useState<
    DatabaseSchedulePreviewRow[] | null
  >(null);
  const [dbPreviewError, setDbPreviewError] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const [confirmingGenerate, setConfirmingGenerate] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const loadDbPreview = useCallback(
    async (targetThrough: string) => {
      const check = validateGenerateBillingPeriodsInput(
        { agreementId: agreement.id, throughDateExclusive: targetThrough },
        { ...agreement, status: 'active' }
      );
      if (!check.isValid) {
        setDbPreviewRows(null);
        setDbPreviewError(check.summaryError);
        return;
      }

      setIsLoadingPreview(true);
      setDbPreviewError(null);
      try {
        const res = await onPreviewDatabaseSchedule(
          agreement.id,
          check.value.throughDateExclusive
        );
        if (!res.ok) {
          setDbPreviewError(res.error);
          setDbPreviewRows(null);
        } else {
          setDbPreviewRows(res.data);
        }
      } finally {
        setIsLoadingPreview(false);
      }
    },
    [agreement, onPreviewDatabaseSchedule]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) {
        return;
      }
      await loadDbPreview(throughDateInput);
    });
    return () => {
      cancelled = true;
    };
  }, [loadDbPreview, throughDateInput]);

  const localPreviewResult = onPreviewLocalSchedule(
    bundle,
    throughDateInput,
    stayCheckOutDate
  );

  const activePreviewRows =
    dbPreviewRows ?? (localPreviewResult.ok ? localPreviewResult.data : null);
  const isUsingServerPreview = dbPreviewRows !== null;

  const scheduleComparison =
    activePreviewRows !== null
      ? compareSchedulePreviewToPersisted(
          activePreviewRows,
          bundle.billingPeriods
        )
      : null;

  const calculatedPeriods = bundle.billingPeriods.filter(
    (p) => p.status === 'calculated'
  );
  const supersededPeriods = bundle.billingPeriods.filter(
    (p) => p.status === 'superseded'
  );

  const handleRequestClose = () => {
    if (isGenerating || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const handleStartGenerateConfirm = () => {
    setDateError(undefined);
    setGenerateError(null);
    setIsAmbiguous(false);

    const validation = validateGenerateBillingPeriodsInput(
      { agreementId: agreement.id, throughDateExclusive: throughDateInput },
      agreement
    );
    if (!validation.isValid) {
      setDateError(validation.fieldErrors.throughDateExclusive);
      setGenerateError(validation.summaryError);
      return;
    }
    setConfirmingGenerate(true);
  };

  const handleConfirmGenerate = async () => {
    if (isGenerating || submitGuardRef.current) {
      return;
    }

    const validation = validateGenerateBillingPeriodsInput(
      { agreementId: agreement.id, throughDateExclusive: throughDateInput },
      agreement
    );
    if (!validation.isValid) {
      setDateError(validation.fieldErrors.throughDateExclusive);
      setGenerateError(validation.summaryError);
      setConfirmingGenerate(false);
      return;
    }

    submitGuardRef.current = true;
    setIsGenerating(true);
    setGenerateError(null);
    setIsAmbiguous(false);

    try {
      const res = await onGenerateBillingPeriods(validation.value);
      if (!res.ok) {
        setGenerateError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }

      const msg = res.reconciled
        ? `Billing period generation confirmed after connection recovery (${res.data.generatedCount} calculated period${res.data.generatedCount === 1 ? '' : 's'}).`
        : `Generated ${res.data.generatedCount} calculated billing period${res.data.generatedCount === 1 ? '' : 's'} through ${formatIsoDateToIndian(validation.value.throughDateExclusive)} (exclusive).`;
      onGenerated?.(msg);
      setConfirmingGenerate(false);
      setActiveTab('saved');
    } finally {
      submitGuardRef.current = false;
      setIsGenerating(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.keyboardWrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close billing schedule dialog"
        onPress={handleRequestClose}
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.overlayBackdrop,
            padding: layout.modalBackdropPadding,
          },
        ]}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              maxWidth: layout.isTablet ? 580 : 520,
            },
          ]}>
          <View
            style={[
              styles.header,
              {
                borderBottomColor: colors.divider,
                paddingHorizontal: layout.modalCardPadding,
              },
            ]}>
            <View style={styles.headerText}>
              <AppText variant="heading" color="textPrimary">
                Rent Schedule & Billing Periods
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {agreement.agreementNumber ?? 'Agreement'} ·{' '}
                {agreement.billingCycle.toUpperCase()} ·{' '}
                {agreement.status.toUpperCase()}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close modal"
              disabled={isGenerating}
              onPress={handleRequestClose}
              style={styles.closeBtn}>
              <AppIcon name="close" size="md" color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.body,
              { padding: layout.modalCardPadding },
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}>
            <View
              style={[
                styles.summaryBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}>
              <View style={styles.rowBetween}>
                <AppText variant="label" color="textSecondary">
                  Saved Calculated Rent
                </AppText>
                <AppText variant="subheading" color="primary" tabularNums>
                  {formatPaiseInr(bundle.billingSummary.totalCalculatedPaise)}
                </AppText>
              </View>
              <AppText variant="caption" color="textSecondary">
                {bundle.billingSummary.calculatedPeriodCount} saved period
                {bundle.billingSummary.calculatedPeriodCount === 1 ? '' : 's'} ·{' '}
                {bundle.billingSummary.totalOccupiedDays} chargeable days
                {bundle.billingSummary.coveredStartDate &&
                bundle.billingSummary.coveredEndExclusive
                  ? ` (${formatIsoDateToIndian(bundle.billingSummary.coveredStartDate)} → ${formatIsoDateToIndian(bundle.billingSummary.coveredEndExclusive)})`
                  : ''}
              </AppText>
              <AppText variant="caption" color="textMuted">
                Calculated rent only — rent payments and allocations are managed
                separately.
              </AppText>
            </View>

            {scheduleComparison &&
            !scheduleComparison.matches &&
            agreement.status !== 'draft' &&
            agreement.status !== 'cancelled' ? (
              <View
                style={[
                  styles.banner,
                  {
                    backgroundColor: colors.warningSurface,
                    borderColor: colors.warningBorder,
                  },
                ]}>
                <AppIcon name="warning" size="sm" color={colors.warning} />
                <View style={styles.flexText}>
                  <AppText variant="label" color="warning">
                    Saved Billing Periods Need Sync
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    The preview for{' '}
                    {formatIsoDateToIndian(throughDateInput.trim())} differs
                    from persisted billing periods (
                    {scheduleComparison.missingPeriodStarts.length} missing,{' '}
                    {scheduleComparison.mismatchedPeriodStarts.length} changed,{' '}
                    {scheduleComparison.extraPersistedStarts.length} extra).
                    {canGenerate
                      ? ' Use Generate / Recalculate Periods below to persist.'
                      : ' Ask the property owner to generate billing periods.'}
                  </AppText>
                </View>
              </View>
            ) : null}

            <View
              style={[
                styles.tabRow,
                layout.isSmallPhone && styles.tabColumn,
              ]}>
              <AppButton
                label={`Saved Periods (${calculatedPeriods.length})`}
                size="sm"
                variant={activeTab === 'saved' ? 'primary' : 'outline'}
                onPress={() => setActiveTab('saved')}
                fullWidth={layout.isSmallPhone}
                style={layout.isSmallPhone ? undefined : styles.flexBtn}
              />
              <AppButton
                label="Schedule Preview"
                size="sm"
                variant={activeTab === 'preview' ? 'primary' : 'outline'}
                onPress={() => setActiveTab('preview')}
                fullWidth={layout.isSmallPhone}
                style={layout.isSmallPhone ? undefined : styles.flexBtn}
              />
            </View>

            {activeTab === 'saved' ? (
              <View style={styles.sectionBlock}>
                {calculatedPeriods.length === 0 ? (
                  <EmptyState
                    icon="schedule"
                    title="No Saved Billing Periods"
                    description={
                      agreement.status === 'draft'
                        ? 'Draft agreements do not have persisted billing periods. Activate the agreement first, or inspect the Schedule Preview tab.'
                        : 'No billing periods have been persisted for this agreement yet.'
                    }
                  />
                ) : (
                  <SurfaceCard padded={false}>
                    {calculatedPeriods.map((period, idx) => {
                      const sliceText =
                        period.termSlices.length > 0
                          ? ` · ${period.termSlices
                              .map(
                                (s) =>
                                  `${s.days}d @ ${formatPaiseInr(s.rentAmountPaise)}`
                              )
                              .join(' + ')}`
                          : '';
                      return (
                        <ListRow
                          key={period.id}
                          title={`${formatIsoDateToIndian(period.periodStart)} → ${formatIsoDateToIndian(period.periodEndExclusive)}`}
                          subtitle={`Due ${formatIsoDateToIndian(period.dueDate)} · ${period.occupiedDays}/${period.denominatorDays} days${sliceText}`}
                          leadingIcon="rupee"
                          trailingAccessory={
                            <View style={styles.amountCol}>
                              <AppText variant="bodyMedium" color="primary" tabularNums>
                                {formatPaiseInr(period.calculatedAmountPaise)}
                              </AppText>
                              <StatusBadge label="Saved" tone="success" />
                            </View>
                          }
                          showDivider={idx < calculatedPeriods.length - 1}
                        />
                      );
                    })}
                  </SurfaceCard>
                )}

                {supersededPeriods.length > 0 ? (
                  <View style={styles.sectionBlock}>
                    <AppButton
                      label={
                        showSuperseded
                          ? `Hide Superseded History (${supersededPeriods.length})`
                          : `Show Superseded History (${supersededPeriods.length})`
                      }
                      size="sm"
                      variant="ghost"
                      onPress={() => setShowSuperseded((prev) => !prev)}
                    />
                    {showSuperseded ? (
                      <SurfaceCard padded={false}>
                        {supersededPeriods.map((period, idx) => (
                          <ListRow
                            key={period.id}
                            title={`${formatIsoDateToIndian(period.periodStart)} → ${formatIsoDateToIndian(period.periodEndExclusive)}`}
                            subtitle={`Superseded · Due ${formatIsoDateToIndian(period.dueDate)} · ${period.occupiedDays}/${period.denominatorDays} days`}
                            trailingAccessory={
                              <View style={styles.amountCol}>
                                <AppText
                                  variant="caption"
                                  color="textSecondary"
                                  tabularNums>
                                  {formatPaiseInr(period.calculatedAmountPaise)}
                                </AppText>
                                <StatusBadge
                                  label="Superseded"
                                  tone="neutral"
                                />
                              </View>
                            }
                            showDivider={idx < supersededPeriods.length - 1}
                          />
                        ))}
                      </SurfaceCard>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.sectionBlock}>
                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor: colors.infoSurface,
                      borderColor: colors.infoBorder,
                    },
                  ]}>
                  <AppIcon name="info" size="sm" color={colors.info} />
                  <AppText
                    variant="caption"
                    color="info"
                    style={styles.flexText}>
                    {isUsingServerPreview
                      ? 'Preview Only — calculated by database preview RPC and NOT saved to billing periods.'
                      : 'Local Preview Only — calculated offline using agreement terms and NOT saved to billing periods.'}
                  </AppText>
                </View>

                {dbPreviewError && !activePreviewRows ? (
                  <ErrorState
                    title="Preview Unavailable"
                    message={dbPreviewError}
                  />
                ) : activePreviewRows && activePreviewRows.length === 0 ? (
                  <EmptyState
                    icon="schedule"
                    title="Zero Chargeable Periods"
                    description="No chargeable days fall before the selected exclusive through date (or the agreement is cancelled / same-day exit)."
                  />
                ) : activePreviewRows ? (
                  <SurfaceCard padded={false}>
                    {activePreviewRows.map((row, idx) => {
                      const sliceText =
                        row.termSlices.length > 0
                          ? ` · ${row.termSlices
                              .map(
                                (s) =>
                                  `${s.days}d @ ${formatPaiseInr(s.rentAmountPaise)}`
                              )
                              .join(' + ')}`
                          : '';
                      return (
                        <ListRow
                          key={`${row.periodStart}:${idx}`}
                          title={`${formatIsoDateToIndian(row.periodStart)} → ${formatIsoDateToIndian(row.periodEndExclusive)}`}
                          subtitle={`Due ${formatIsoDateToIndian(row.dueDate)} · ${row.occupiedDays}/${row.denominatorDays} days${sliceText}`}
                          leadingIcon="schedule"
                          trailingAccessory={
                            <View style={styles.amountCol}>
                              <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                                {formatPaiseInr(row.calculatedAmountPaise)}
                              </AppText>
                              <StatusBadge label="Preview Only" tone="info" />
                            </View>
                          }
                          showDivider={idx < activePreviewRows.length - 1}
                        />
                      );
                    })}
                  </SurfaceCard>
                ) : null}

                {isLoadingPreview ? (
                  <AppText variant="caption" color="textMuted">
                    Syncing database schedule preview...
                  </AppText>
                ) : null}
              </View>
            )}

            <View
              style={[
                styles.genCard,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}>
              <AppText variant="subheading" color="textPrimary">
                {canGenerate
                  ? 'Generate / Recalculate Billing Periods'
                  : 'Schedule Through Date'}
              </AppText>

              <AgreementDateField
                label="Through Date (Exclusive YYYY-MM-DD)"
                required
                value={throughDateInput}
                onChangeText={(next) => {
                  setThroughDateInput(next);
                  setConfirmingGenerate(false);
                  if (dateError) setDateError(undefined);
                  if (generateError) setGenerateError(null);
                }}
                editable={!isGenerating}
                errorText={dateError}
                helperText="Exclusive cutoff: periods starting strictly before this date are included."
                presets={[
                  {
                    label: 'End of Current Month',
                    isoDate: endOfCurrentMonthExclusive,
                  },
                  {
                    label: 'Through Today (IST)',
                    isoDate: throughTodayExclusive,
                  },
                  ...(agreement.endDate
                    ? [
                        {
                          label: 'Agreement End',
                          isoDate: agreement.endDate,
                        },
                      ]
                    : []),
                ]}
              />

              {generateError ? (
                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor: isAmbiguous
                        ? colors.warningSurface
                        : colors.errorSurface,
                      borderColor: isAmbiguous
                        ? colors.warningBorder
                        : colors.errorBorder,
                    },
                  ]}>
                  <AppIcon
                    name={isAmbiguous ? 'warning' : 'error'}
                    size="sm"
                    color={isAmbiguous ? colors.warning : colors.error}
                  />
                  <AppText
                    variant="caption"
                    color={isAmbiguous ? 'warning' : 'error'}
                    style={styles.flexText}>
                    {generateError}
                  </AppText>
                </View>
              ) : null}

              {canGenerate ? (
                confirmingGenerate ? (
                  <View
                    style={[
                      styles.confirmBox,
                      {
                        backgroundColor: colors.warningSurface,
                        borderColor: colors.warningBorder,
                      },
                    ]}>
                    <AppText variant="label" color="warning">
                      Confirm Billing Period Generation
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      This will generate or recalculate persisted billing
                      periods strictly before{' '}
                      {formatIsoDateToIndian(throughDateInput.trim())}. Any
                      changed periods will be marked superseded and existing
                      payment allocations will be reconciled automatically in
                      FIFO order.
                    </AppText>
                    <View
                      style={[
                        styles.tabRow,
                        layout.isSmallPhone && styles.tabColumnReverse,
                      ]}>
                      <AppButton
                        label="Cancel"
                        size="sm"
                        variant="outline"
                        disabled={isGenerating}
                        onPress={() => setConfirmingGenerate(false)}
                        fullWidth={layout.isSmallPhone}
                        style={layout.isSmallPhone ? undefined : styles.flexBtn}
                      />
                      <AppButton
                        label="Confirm Generate"
                        size="sm"
                        variant="primary"
                        loading={isGenerating}
                        disabled={isGenerating}
                        onPress={() => {
                          void handleConfirmGenerate();
                        }}
                        fullWidth={layout.isSmallPhone}
                        style={layout.isSmallPhone ? undefined : styles.flexBtn}
                      />
                    </View>
                  </View>
                ) : (
                  <AppButton
                    label="Generate / Recalculate Periods"
                    variant="primary"
                    leadingIcon="payments"
                    disabled={isGenerating}
                    onPress={handleStartGenerateConfirm}
                  />
                )
              ) : (
                <AppText variant="caption" color="textSecondary">
                  {!canManageRentAgreements
                    ? 'Read-only view: only the active property owner can generate or recalculate persisted billing periods.'
                    : 'Draft or cancelled agreements cannot generate persisted billing periods.'}
                </AppText>
              )}
            </View>
          </ScrollView>

          <View
            style={[
              styles.footer,
              {
                borderTopColor: colors.divider,
                backgroundColor: colors.surfaceSubtle,
                padding: layout.modalCardPadding,
              },
            ]}>
            <AppButton
              label="Close"
              variant="outline"
              disabled={isGenerating}
              onPress={handleRequestClose}
              style={styles.flexBtn}
            />
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function BillingScheduleModal({
  visible,
  bundle,
  stayCheckOutDate,
  canManageRentAgreements,
  initialTab,
  onClose,
  onPreviewDatabaseSchedule,
  onPreviewLocalSchedule,
  onGenerateBillingPeriods,
  onGenerated,
}: BillingScheduleModalProps) {
  if (!visible || !bundle) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <BillingScheduleModalContent
        key={`schedule:${bundle.agreement.id}:${bundle.agreement.updatedAt}:${bundle.terms.length}:${initialTab ?? 'auto'}`}
        bundle={bundle}
        stayCheckOutDate={stayCheckOutDate}
        canManageRentAgreements={canManageRentAgreements}
        initialTab={initialTab}
        onClose={onClose}
        onPreviewDatabaseSchedule={onPreviewDatabaseSchedule}
        onPreviewLocalSchedule={onPreviewLocalSchedule}
        onGenerateBillingPeriods={onGenerateBillingPeriods}
        onGenerated={onGenerated}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboardWrapper: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialog: {
    width: '100%',
    maxHeight: '92%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.md,
    borderBottomWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  headerText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  closeBtn: {
    padding: Spacing.xs,
  },
  body: {
    gap: Spacing.md,
  },
  summaryBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xxs,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  tabRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  tabColumn: {
    flexDirection: 'column',
  },
  tabColumnReverse: {
    flexDirection: 'column-reverse',
  },
  flexBtn: {
    flex: 1,
  },
  sectionBlock: {
    gap: Spacing.sm,
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: Spacing.xxs,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  flexText: {
    flex: 1,
  },
  genCard: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  confirmBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.sm,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderTopWidth: LayoutConstants.borderWidth,
  },
});
