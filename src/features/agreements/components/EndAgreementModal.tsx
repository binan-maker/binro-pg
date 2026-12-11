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

import { AppButton, AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import type { TenantStayRecord } from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import type { EndAgreementMutationResult } from '../agreement-controller';
import type {
  AgreementActionResult,
  AgreementBundle,
  EndAgreementInput,
} from '../types';
import { validateEndAgreementInput } from '../validation';
import { AgreementDateField } from './AgreementDateField';

export interface EndAgreementModalProps {
  visible: boolean;
  bundle: AgreementBundle | null;
  stay: TenantStayRecord | null;
  onClose: () => void;
  onEndAgreement: (
    input: EndAgreementInput
  ) => Promise<AgreementActionResult<EndAgreementMutationResult>>;
  onEnded?: (message: string) => void;
}

interface EndAgreementModalContentProps {
  bundle: AgreementBundle;
  stay: TenantStayRecord | null;
  onClose: () => void;
  onEndAgreement: EndAgreementModalProps['onEndAgreement'];
  onEnded?: EndAgreementModalProps['onEnded'];
}

function EndAgreementModalContent({
  bundle,
  stay,
  onClose,
  onEndAgreement,
  onEnded,
}: EndAgreementModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const agreement = bundle.agreement;
  const todayIst = getTodayIndianIsoDate();

  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [endDate, setEndDate] = useState(
    agreement.endDate ?? stay?.checkOutDate ?? todayIst
  );
  const [syncPeriods, setSyncPeriods] = useState(true);
  const [dateError, setDateError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const buildValidation = () =>
    validateEndAgreementInput(
      {
        agreementId: agreement.id,
        endDate,
        generatePeriodsThroughDate: syncPeriods ? endDate : null,
      },
      agreement,
      stay
        ? {
            id: stay.id,
            propertyId: stay.propertyId,
            tenantId: stay.tenantId,
            status: stay.status,
            checkInDate: stay.checkInDate,
            checkOutDate: stay.checkOutDate,
          }
        : null
    );

  const handleReview = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    setDateError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    const validation = buildValidation();
    if (!validation.isValid) {
      setDateError(validation.fieldErrors.endDate);
      setSubmitError(validation.summaryError);
      return;
    }
    setStep('confirm');
  };

  const handleConfirm = async () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    const validation = buildValidation();
    if (!validation.isValid) {
      setDateError(validation.fieldErrors.endDate);
      setSubmitError(validation.summaryError);
      setStep('edit');
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onEndAgreement({
        agreementId: agreement.id,
        endDate: validation.value.endDate,
        generatePeriodsThroughDate: syncPeriods
          ? validation.value.endDate
          : null,
      });

      if (!res.ok) {
        setSubmitError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }

      const agrNum = agreement.agreementNumber ?? 'Agreement';
      let msg = `${agrNum} ended effective ${formatIsoDateToIndian(validation.value.endDate)} (exclusive).`;
      if (typeof res.data.generatedPeriodCount === 'number') {
        msg = `${agrNum} ended and synced (${res.data.generatedPeriodCount} billing period${res.data.generatedPeriodCount === 1 ? '' : 's'} active).`;
      } else if (res.data.periodGenerationWarning) {
        msg = `${agrNum} ended cleanly, but billing period sync reported: ${res.data.periodGenerationWarning}`;
      }
      if (res.reconciled) {
        msg = `${agrNum} end state confirmed after connection recovery.`;
      }
      onEnded?.(msg);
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
        accessibilityLabel="Close end agreement dialog"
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
                {step === 'edit' ? 'End Rent Agreement' : 'Confirm Agreement End'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {agreement.agreementNumber ?? 'Active Agreement'} · Started{' '}
                {formatIsoDateToIndian(agreement.startDate)}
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

            {step === 'edit' ? (
              <>
                <AgreementDateField
                  label="End Date (Exclusive YYYY-MM-DD)"
                  required
                  value={endDate}
                  onChangeText={(next) => {
                    setEndDate(next);
                    if (dateError) setDateError(undefined);
                    if (submitError) setSubmitError(null);
                  }}
                  editable={!isSubmitting}
                  errorText={dateError}
                  helperText="Exclusive date: days strictly before this date are billed; this date itself is not charged."
                  presets={[
                    { label: 'Today (IST)', isoDate: todayIst },
                    ...(stay?.checkOutDate
                      ? [
                          {
                            label: 'Stay Checkout',
                            isoDate: stay.checkOutDate,
                          },
                        ]
                      : []),
                  ]}
                />

                <View
                  style={[
                    styles.toggleCard,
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
                      Recalculate billing periods through end date
                    </AppText>
                    <AppButton
                      label={syncPeriods ? 'Yes' : 'Later'}
                      size="sm"
                      variant={syncPeriods ? 'secondary' : 'outline'}
                      disabled={isSubmitting}
                      onPress={() => setSyncPeriods((prev) => !prev)}
                    />
                  </View>
                  <AppText variant="caption" color="textSecondary">
                    Recommended: invokes billing period generation through the
                    exclusive end date, superseding any periods after closure
                    and reconciling existing payment allocations.
                  </AppText>
                </View>
              </>
            ) : (
              <View
                style={[
                  styles.confirmCard,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppText variant="label" color="textPrimary">
                  Proposed Agreement Closure
                </AppText>
                <AppText variant="bodyMedium" color="primary">
                  Exclusive End Date: {formatIsoDateToIndian(endDate.trim())}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {syncPeriods
                    ? 'Billing periods will also be synced/recalculated immediately through this end date.'
                    : 'Billing periods will remain as-is until you generate or recalculate them later.'}
                </AppText>
              </View>
            )}

            <View
              style={[
                styles.banner,
                {
                  backgroundColor: colors.warningSurface,
                  borderColor: colors.warningBorder,
                },
              ]}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <View style={styles.bannerContent}>
                <AppText variant="label" color="warning">
                  Consequences of Ending an Agreement
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Once ended, the agreement becomes permanently immutable (no
                  further terms or header edits).
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Ending an agreement does NOT check out the tenant stay.
                </AppText>
              </View>
            </View>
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
            {step === 'edit' ? (
              <>
                <AppButton
                  label="Cancel"
                  variant="outline"
                  disabled={isSubmitting}
                  onPress={handleRequestClose}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.flexBtn}
                />
                <AppButton
                  label="Review End"
                  variant="primary"
                  disabled={isSubmitting}
                  onPress={handleReview}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.flexBtn}
                />
              </>
            ) : (
              <>
                <AppButton
                  label="Back"
                  variant="outline"
                  disabled={isSubmitting}
                  onPress={() => setStep('edit')}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.flexBtn}
                />
                <AppButton
                  label="Confirm End"
                  variant="danger"
                  loading={isSubmitting}
                  disabled={isSubmitting}
                  onPress={() => {
                    void handleConfirm();
                  }}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.flexBtn}
                />
              </>
            )}
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function EndAgreementModal({
  visible,
  bundle,
  stay,
  onClose,
  onEndAgreement,
  onEnded,
}: EndAgreementModalProps) {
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
      <EndAgreementModalContent
        key={`end:${bundle.agreement.id}:${bundle.agreement.updatedAt}`}
        bundle={bundle}
        stay={stay}
        onClose={onClose}
        onEndAgreement={onEndAgreement}
        onEnded={onEnded}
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
  toggleCard: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  confirmCard: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerContent: {
    flex: 1,
    gap: Spacing.xs,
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
  flexBtn: {
    flex: 1,
  },
});
