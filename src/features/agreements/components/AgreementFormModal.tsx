import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { AppButton, AppIcon, AppInput, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  formatPaiseForInput,
  formatPaiseInr,
  parseRupeesToPaise,
} from '@/features/financial';
import { getNextMonthStartIso } from '@/features/rent/dates';
import type { BillingCycle } from '@/features/rent/types';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import type { TenantStayRecord } from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type { CreateAgreementMutationResult } from '../agreement-controller';
import type {
  AgreementActionResult,
  AgreementBundle,
  CreateAgreementInput,
  UpdateDraftAgreementInput,
} from '../types';
import {
  AGREEMENT_NOTES_MAX_LENGTH,
  AGREEMENT_NUMBER_MAX_LENGTH,
  AGREEMENT_TERM_NOTES_MAX_LENGTH,
  validateCreateAgreementInput,
  validateUpdateDraftAgreementInput,
} from '../validation';
import { AgreementDateField } from './AgreementDateField';

export type AgreementFormModalConfig =
  | {
      mode: 'create';
      stay: TenantStayRecord;
      tenantName: string;
      existingStayAgreements: readonly AgreementBundle[];
    }
  | {
      mode: 'edit_draft';
      bundle: AgreementBundle;
      stay: TenantStayRecord | null;
      tenantName: string;
    };

export interface AgreementFormModalProps {
  visible: boolean;
  config: AgreementFormModalConfig | null;
  onClose: () => void;
  onCreateAgreement: (
    input: CreateAgreementInput
  ) => Promise<AgreementActionResult<CreateAgreementMutationResult>>;
  onUpdateDraftAgreement: (
    input: UpdateDraftAgreementInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  onSuccess?: (message: string) => void;
}

interface AgreementFormContentProps {
  config: AgreementFormModalConfig;
  onClose: () => void;
  onCreateAgreement: AgreementFormModalProps['onCreateAgreement'];
  onUpdateDraftAgreement: AgreementFormModalProps['onUpdateDraftAgreement'];
  onSuccess?: AgreementFormModalProps['onSuccess'];
}

function AgreementFormContent({
  config,
  onClose,
  onCreateAgreement,
  onUpdateDraftAgreement,
  onSuccess,
}: AgreementFormContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const todayIst = getTodayIndianIsoDate();
  const defaultNextMonthStart = getNextMonthStartIso(todayIst);

  const isCreate = config.mode === 'create';
  const existingAgreement =
    config.mode === 'edit_draft' ? config.bundle.agreement : null;

  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    existingAgreement ? existingAgreement.billingCycle : 'monthly'
  );
  const [startDate, setStartDate] = useState(
    existingAgreement
      ? existingAgreement.startDate
      : config.mode === 'create'
        ? config.stay.checkInDate
        : todayIst
  );
  const [endDate, setEndDate] = useState(existingAgreement?.endDate ?? '');
  const [dueDay, setDueDay] = useState(
    existingAgreement ? String(existingAgreement.dueDay) : '5'
  );
  const [agreementNumber, setAgreementNumber] = useState(
    existingAgreement?.agreementNumber ?? ''
  );
  const [rentRupeesInput, setRentRupeesInput] = useState(
    config.mode === 'edit_draft' && config.bundle.terms[0]
      ? formatPaiseForInput(config.bundle.terms[0].rentAmountPaise)
      : ''
  );
  const [termNotes, setTermNotes] = useState('');
  const [notes, setNotes] = useState(existingAgreement?.notes ?? '');
  const [activateOnCreate, setActivateOnCreate] = useState(true);
  const [generateInitialPeriods, setGenerateInitialPeriods] = useState(true);
  const [generateThroughDate, setGenerateThroughDate] = useState(
    defaultNextMonthStart
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const rentPreviewParsed = parseRupeesToPaise(rentRupeesInput, {
    allowZero: false,
    fieldLabel: 'Initial rent amount',
  });

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const handleSubmit = async () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguous(false);

    if (config.mode === 'create') {
      const input: CreateAgreementInput = {
        stayId: config.stay.id,
        billingCycle,
        startDate,
        endDate: endDate.trim() ? endDate.trim() : null,
        dueDay: billingCycle === 'daily' ? dueDay.trim() || '1' : dueDay,
        rentRupeesInput,
        agreementNumber,
        activate: activateOnCreate,
        generatePeriodsThroughDate:
          activateOnCreate && generateInitialPeriods
            ? generateThroughDate.trim() || null
            : null,
        notes,
        termNotes,
      };

      const validation = validateCreateAgreementInput(input, {
        stay: {
          id: config.stay.id,
          propertyId: config.stay.propertyId,
          tenantId: config.stay.tenantId,
          status: config.stay.status,
          checkInDate: config.stay.checkInDate,
          checkOutDate: config.stay.checkOutDate,
        },
        existingStayAgreements: config.existingStayAgreements.map(
          (b) => b.agreement
        ),
      });

      if (!validation.isValid) {
        const nextErrors: Record<string, string> = {};
        for (const [k, v] of Object.entries(validation.fieldErrors)) {
          if (v) nextErrors[k] = v;
        }
        setFieldErrors(nextErrors);
        setSubmitError(validation.summaryError);
        return;
      }

      submitGuardRef.current = true;
      setIsSubmitting(true);
      try {
        const res = await onCreateAgreement(input);
        if (!res.ok) {
          setSubmitError(res.error);
          setIsAmbiguous(res.outcome === 'ambiguous');
          return;
        }

        const agrNum =
          res.data.bundle.agreement.agreementNumber ?? 'Rent agreement';
        let message = activateOnCreate
          ? `${agrNum} created and activated.`
          : `${agrNum} saved as draft.`;
        if (typeof res.data.generatedPeriodCount === 'number') {
          message = `${agrNum} activated with ${res.data.generatedPeriodCount} billing period${res.data.generatedPeriodCount === 1 ? '' : 's'} generated.`;
        } else if (res.data.periodGenerationWarning) {
          message = `${agrNum} created cleanly, but initial billing period generation did not complete: ${res.data.periodGenerationWarning}`;
        }
        if (res.reconciled) {
          message = `${agrNum} confirmed after connection recovery.`;
        }
        onSuccess?.(message);
        onClose();
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    const editInput: UpdateDraftAgreementInput = {
      agreementId: config.bundle.agreement.id,
      agreementNumber,
      billingCycle,
      startDate,
      endDate: endDate.trim() ? endDate.trim() : null,
      dueDay: billingCycle === 'daily' ? dueDay.trim() || '1' : dueDay,
      notes,
    };

    const validation = validateUpdateDraftAgreementInput(
      editInput,
      config.bundle.agreement,
      config.bundle.terms,
      config.stay
        ? {
            id: config.stay.id,
            propertyId: config.stay.propertyId,
            tenantId: config.stay.tenantId,
            status: config.stay.status,
            checkInDate: config.stay.checkInDate,
            checkOutDate: config.stay.checkOutDate,
          }
        : null
    );

    if (!validation.isValid) {
      const nextErrors: Record<string, string> = {};
      for (const [k, v] of Object.entries(validation.fieldErrors)) {
        if (v) nextErrors[k] = v;
      }
      setFieldErrors(nextErrors);
      setSubmitError(validation.summaryError);
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onUpdateDraftAgreement(editInput);
      if (!res.ok) {
        setSubmitError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }

      onSuccess?.(
        res.reconciled
          ? 'Draft rent agreement changes confirmed after connection recovery.'
          : 'Draft rent agreement updated.'
      );
      onClose();
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.keyboardWrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close rent agreement form"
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
              maxWidth: layout.modalMaxWidth,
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
                {isCreate ? 'New Rent Agreement' : 'Edit Draft Agreement'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {config.tenantName} ·{' '}
                {isCreate ? 'Active Stay' : existingAgreement?.agreementNumber}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close modal"
              disabled={isSubmitting}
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
            {submitError ? (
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
                  {submitError}
                </AppText>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <AppText variant="label" color="textPrimary">
                Billing Cycle *
              </AppText>
              <View style={styles.segmentRow}>
                <AppButton
                  label="Monthly"
                  size="sm"
                  variant={billingCycle === 'monthly' ? 'primary' : 'outline'}
                  disabled={isSubmitting}
                  onPress={() => setBillingCycle('monthly')}
                  style={styles.flexBtn}
                />
                <AppButton
                  label="Daily"
                  size="sm"
                  variant={billingCycle === 'daily' ? 'primary' : 'outline'}
                  disabled={isSubmitting}
                  onPress={() => setBillingCycle('daily')}
                  style={styles.flexBtn}
                />
              </View>
              {fieldErrors.billingCycle ? (
                <AppText variant="caption" color="error">
                  {fieldErrors.billingCycle}
                </AppText>
              ) : null}
            </View>

            <AgreementDateField
              label="Start Date (Inclusive)"
              required
              value={startDate}
              onChangeText={(next) => {
                setStartDate(next);
                if (fieldErrors.startDate) {
                  setFieldErrors((prev) => ({ ...prev, startDate: '' }));
                }
              }}
              editable={!isSubmitting}
              errorText={fieldErrors.startDate || undefined}
              helperText={
                config.stay
                  ? `Stay checked in ${config.stay.checkInDate}`
                  : 'First chargeable day'
              }
              presets={
                config.stay
                  ? [
                      {
                        label: 'Stay Check-in',
                        isoDate: config.stay.checkInDate,
                      },
                      { label: 'Today (IST)', isoDate: todayIst },
                    ]
                  : [{ label: 'Today (IST)', isoDate: todayIst }]
              }
            />

            <AgreementDateField
              label="End Date (Exclusive, Optional)"
              value={endDate}
              onChangeText={(next) => {
                setEndDate(next);
                if (fieldErrors.endDate) {
                  setFieldErrors((prev) => ({ ...prev, endDate: '' }));
                }
              }}
              editable={!isSubmitting}
              errorText={fieldErrors.endDate || undefined}
              helperText="Leave blank for open-ended stay. If set, this checkout/stop date itself is NOT charged."
            />

            {billingCycle === 'monthly' ? (
              <AppInput
                label="Monthly Due Day (1–31)"
                required
                value={dueDay}
                onChangeText={(next) => {
                  setDueDay(next);
                  if (fieldErrors.dueDay) {
                    setFieldErrors((prev) => ({ ...prev, dueDay: '' }));
                  }
                }}
                editable={!isSubmitting}
                keyboardType="number-pad"
                maxLength={2}
                placeholder="5"
                errorText={fieldErrors.dueDay || undefined}
                helperText="First partial month is due on agreement start; later months clamp to month length (e.g. Feb 28/29)."
              />
            ) : null}

            <AppInput
              label="Agreement Number (Optional)"
              value={agreementNumber}
              onChangeText={(next) => {
                setAgreementNumber(next);
                if (fieldErrors.agreementNumber) {
                  setFieldErrors((prev) => ({ ...prev, agreementNumber: '' }));
                }
              }}
              editable={!isSubmitting}
              maxLength={AGREEMENT_NUMBER_MAX_LENGTH}
              placeholder="Leave blank to auto-generate (e.g. AGR-...)"
              errorText={fieldErrors.agreementNumber || undefined}
            />

            {isCreate ? (
              <>
                <AppInput
                  label={
                    billingCycle === 'monthly'
                      ? 'Initial Monthly Rent (INR)'
                      : 'Initial Daily Rent (INR)'
                  }
                  required
                  value={rentRupeesInput}
                  onChangeText={(next) => {
                    setRentRupeesInput(next);
                    if (fieldErrors.rentRupeesInput) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        rentRupeesInput: '',
                      }));
                    }
                  }}
                  editable={!isSubmitting}
                  keyboardType="decimal-pad"
                  placeholder={billingCycle === 'monthly' ? '8500' : '450'}
                  errorText={fieldErrors.rentRupeesInput || undefined}
                  helperText={
                    rentPreviewParsed.ok
                      ? `Stored exactly as ${formatPaiseInr(rentPreviewParsed.paise)} (${rentPreviewParsed.paise} paise)`
                      : 'Supports up to 2 decimal places (e.g. 8500 or 8500.50)'
                  }
                />

                <AppInput
                  label="Initial Term Notes (Optional)"
                  value={termNotes}
                  onChangeText={setTermNotes}
                  editable={!isSubmitting}
                  maxLength={AGREEMENT_TERM_NOTES_MAX_LENGTH}
                  placeholder="Optional rate note (e.g. 2-sharing standard rent)"
                  errorText={fieldErrors.termNotes || undefined}
                />

                <View style={styles.fieldGroup}>
                  <AppText variant="label" color="textPrimary">
                    Creation Status
                  </AppText>
                  <View
                    style={[
                      styles.segmentRow,
                      layout.isSmallPhone && styles.segmentColumn,
                    ]}>
                    <AppButton
                      label="Create & Activate"
                      size="sm"
                      variant={activateOnCreate ? 'primary' : 'outline'}
                      disabled={isSubmitting}
                      onPress={() => setActivateOnCreate(true)}
                      fullWidth={layout.isSmallPhone}
                      style={layout.isSmallPhone ? undefined : styles.flexBtn}
                    />
                    <AppButton
                      label="Save as Draft"
                      size="sm"
                      variant={!activateOnCreate ? 'primary' : 'outline'}
                      disabled={isSubmitting}
                      onPress={() => setActivateOnCreate(false)}
                      fullWidth={layout.isSmallPhone}
                      style={layout.isSmallPhone ? undefined : styles.flexBtn}
                    />
                  </View>
                  <AppText variant="caption" color="textSecondary">
                    {activateOnCreate
                      ? 'Activating immediately locks cycle, start date, due day, and agreement number. Rate changes later add a new versioned term.'
                      : 'Draft agreements let you edit header details or draft terms before activating. Drafts cannot generate billing periods.'}
                  </AppText>
                </View>

                {activateOnCreate ? (
                  <View
                    style={[
                      styles.subCard,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                      },
                    ]}>
                    <View style={styles.toggleRow}>
                      <AppText
                        variant="label"
                        color="textPrimary"
                        style={styles.flexText}>
                        Generate initial billing periods after activation
                      </AppText>
                      <AppButton
                        label={generateInitialPeriods ? 'Yes' : 'Skip'}
                        size="sm"
                        variant={generateInitialPeriods ? 'secondary' : 'outline'}
                        disabled={isSubmitting}
                        onPress={() =>
                          setGenerateInitialPeriods((prev) => !prev)
                        }
                      />
                    </View>
                    {generateInitialPeriods ? (
                      <AgreementDateField
                        label="Generate Through Date (Exclusive)"
                        value={generateThroughDate}
                        onChangeText={setGenerateThroughDate}
                        editable={!isSubmitting}
                        errorText={
                          fieldErrors.generatePeriodsThroughDate || undefined
                        }
                        helperText="Periods strictly before this date will be persisted immediately."
                        presets={[
                          {
                            label: 'End of Current Month',
                            isoDate: defaultNextMonthStart,
                          },
                        ]}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : (
              <View
                style={[
                  styles.banner,
                  {
                    backgroundColor: colors.infoSurface,
                    borderColor: colors.infoBorder,
                  },
                ]}>
                <AppIcon name="info" size="sm" color={colors.info} />
                <AppText variant="caption" color="info" style={styles.flexText}>
                  To edit draft rent amounts or term effective dates, use the
                  Edit button beside each term on the agreement card.
                </AppText>
              </View>
            )}

            <AppInput
              label="Agreement Notes (Optional)"
              value={notes}
              onChangeText={(next) => {
                setNotes(next);
                if (fieldErrors.notes) {
                  setFieldErrors((prev) => ({ ...prev, notes: '' }));
                }
              }}
              editable={!isSubmitting}
              multiline
              numberOfLines={3}
              maxLength={AGREEMENT_NOTES_MAX_LENGTH}
              placeholder="Optional agreement terms or billing remarks"
              errorText={fieldErrors.notes || undefined}
            />
          </ScrollView>

          <View
            style={[
              styles.footer,
              layout.isSmallPhone ? styles.footerStacked : styles.footerRow,
              {
                borderTopColor: colors.divider,
                backgroundColor: colors.surfaceSubtle,
                padding: layout.modalCardPadding,
              },
            ]}>
            <AppButton
              label="Cancel"
              variant="outline"
              disabled={isSubmitting}
              onPress={handleRequestClose}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.flexBtn}
            />
            <AppButton
              label={
                isCreate
                  ? activateOnCreate
                    ? 'Create & Activate'
                    : 'Save Draft'
                  : 'Save Changes'
              }
              variant="primary"
              loading={isSubmitting}
              disabled={isSubmitting}
              onPress={() => {
                void handleSubmit();
              }}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.flexBtn}
            />
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function AgreementFormModal({
  visible,
  config,
  onClose,
  onCreateAgreement,
  onUpdateDraftAgreement,
  onSuccess,
}: AgreementFormModalProps) {
  if (!visible || !config) {
    return null;
  }

  const modalKey =
    config.mode === 'create'
      ? `create:${config.stay.id}`
      : `edit:${config.bundle.agreement.id}:${config.bundle.agreement.updatedAt}`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <AgreementFormContent
        key={modalKey}
        config={config}
        onClose={onClose}
        onCreateAgreement={onCreateAgreement}
        onUpdateDraftAgreement={onUpdateDraftAgreement}
        onSuccess={onSuccess}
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
    maxHeight: '90%',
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
  fieldGroup: {
    gap: Spacing.xs,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  segmentColumn: {
    flexDirection: 'column',
  },
  flexBtn: {
    flex: 1,
  },
  subCard: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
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
  footer: {
    gap: Spacing.sm,
    borderTopWidth: LayoutConstants.borderWidth,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerStacked: {
    flexDirection: 'column-reverse',
  },
});
