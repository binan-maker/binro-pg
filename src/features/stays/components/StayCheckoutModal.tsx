import { useEffect, useRef, useState } from 'react';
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
import { compareIsoDates, isValidIsoDate } from '@/features/rent/dates';
import { formatStayLocationLabel } from '@/features/tenants/repository';
import type { TenantStayRecord } from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import { getTodayIndianIsoDate } from '../dates';
import type {
  StayActionResult,
  StayFinancialPrecheck,
  StayRecord,
  VacateStayInput,
} from '../types';
import { STAY_NOTES_MAX_LENGTH, validateCheckoutInput } from '../validation';
import { StayDateField } from './StayDateField';

export interface StayCheckoutModalProps {
  visible: boolean;
  tenantName: string;
  stay: TenantStayRecord | null;
  canManagePayments: boolean;
  onClose: () => void;
  onLoadPrecheck: (stayId: string) => Promise<StayFinancialPrecheck>;
  onVacateStay: (
    input: VacateStayInput,
    currentStay: StayRecord | null
  ) => Promise<StayActionResult<StayRecord>>;
  onInspectDeposit?: (depositId: string) => void;
  onCheckedOut?: (closedStay: StayRecord, reconciled: boolean) => void;
}

function toBaseStayRecord(stay: TenantStayRecord): StayRecord {
  return {
    id: stay.id,
    propertyId: stay.propertyId,
    tenantId: stay.tenantId,
    bedId: stay.bedId,
    previousStayId: stay.previousStayId,
    checkInDate: stay.checkInDate,
    checkOutDate: stay.checkOutDate,
    status: stay.status,
    notes: stay.notes,
    createdBy: '',
    closedBy: null,
    createdAt: stay.createdAt,
    updatedAt: stay.updatedAt,
  };
}

interface StayCheckoutModalContentProps {
  tenantName: string;
  stay: TenantStayRecord;
  canManagePayments: boolean;
  onClose: () => void;
  onLoadPrecheck: StayCheckoutModalProps['onLoadPrecheck'];
  onVacateStay: StayCheckoutModalProps['onVacateStay'];
  onInspectDeposit?: StayCheckoutModalProps['onInspectDeposit'];
  onCheckedOut?: StayCheckoutModalProps['onCheckedOut'];
}

function StayCheckoutModalContent({
  tenantName,
  stay,
  canManagePayments,
  onClose,
  onLoadPrecheck,
  onVacateStay,
  onInspectDeposit,
  onCheckedOut,
}: StayCheckoutModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const initialNotes = stay.notes ?? '';

  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [checkOutDate, setCheckOutDate] = useState(() =>
    getTodayIndianIsoDate()
  );
  const [notes, setNotes] = useState(initialNotes);
  const [dateError, setDateError] = useState<string | undefined>(undefined);
  const [notesError, setNotesError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [precheck, setPrecheck] = useState<StayFinancialPrecheck | null>(null);
  const [isLoadingPrecheck, setIsLoadingPrecheck] = useState(true);

  useEffect(() => {
    let active = true;
    void onLoadPrecheck(stay.id)
      .then((res) => {
        if (active) {
          setPrecheck(res);
          setIsLoadingPrecheck(false);
        }
      })
      .catch(() => {
        if (active) {
          setPrecheck({ status: 'unavailable', agreements: [], deposit: null });
          setIsLoadingPrecheck(false);
        }
      });
    return () => {
      active = false;
    };
  }, [stay.id, onLoadPrecheck]);

  const notesChanged = notes !== initialNotes;
  const locationLabel = formatStayLocationLabel(stay.location);

  const agreementBeforeDateConflict =
    precheck?.status === 'ready' && isValidIsoDate(checkOutDate.trim())
      ? precheck.agreements.find(
          (a) => compareIsoDates(checkOutDate.trim(), a.startDate) < 0
        ) ?? null
      : null;

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const handleReviewStep = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    setDateError(undefined);
    setNotesError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    const validation = validateCheckoutInput(
      {
        stayId: stay.id,
        checkOutDate,
        notes,
        updateNotes: notesChanged,
      },
      toBaseStayRecord(stay)
    );

    if (!validation.isValid) {
      setDateError(validation.fieldErrors.checkOutDate);
      setNotesError(validation.fieldErrors.notes);
      setSubmitError(validation.summaryError);
      return;
    }

    setStep('confirm');
  };

  const handleConfirmCheckout = async () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }

    setDateError(undefined);
    setNotesError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    const validation = validateCheckoutInput(
      {
        stayId: stay.id,
        checkOutDate,
        notes,
        updateNotes: notesChanged,
      },
      toBaseStayRecord(stay)
    );

    if (!validation.isValid) {
      setDateError(validation.fieldErrors.checkOutDate);
      setNotesError(validation.fieldErrors.notes);
      setSubmitError(validation.summaryError);
      setStep('edit');
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await onVacateStay(
        {
          stayId: stay.id,
          checkOutDate: validation.value.checkOutDate,
          updateNotes: notesChanged,
          ...(notesChanged ? { notes: validation.value.notes ?? null } : {}),
        },
        toBaseStayRecord(stay)
      );

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguous(result.outcome === 'ambiguous');
        return;
      }

      onCheckedOut?.(result.data, Boolean(result.reconciled));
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
        accessibilityLabel="Close checkout dialog"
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
                {step === 'edit' ? 'Check Out Resident' : 'Confirm Stay Checkout'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {tenantName} · {locationLabel}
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

            <View
              style={[
                styles.summaryBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}>
              <AppText variant="label" color="textPrimary">
                Active Stay Summary
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Resident: {tenantName}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Bed: {locationLabel}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Check-in Date: {formatIsoDateToIndian(stay.checkInDate)}
              </AppText>
              {step === 'confirm' ? (
                <AppText variant="bodyMedium" color="primary">
                  Proposed Checkout Date:{' '}
                  {formatIsoDateToIndian(checkOutDate.trim())}
                </AppText>
              ) : null}
            </View>

            {step === 'edit' ? (
              <>
                <StayDateField
                  label="Checkout Date (IST)"
                  value={checkOutDate}
                  onChangeText={(next) => {
                    setCheckOutDate(next);
                    if (dateError) setDateError(undefined);
                    if (submitError) setSubmitError(null);
                  }}
                  editable={!isSubmitting}
                  errorText={dateError}
                  helperText={`On or after ${formatIsoDateToIndian(stay.checkInDate)}`}
                />

                <AppInput
                  label="Closing Notes (Optional)"
                  value={notes}
                  onChangeText={(next) => {
                    setNotes(next);
                    if (notesError) setNotesError(undefined);
                    if (submitError) setSubmitError(null);
                  }}
                  editable={!isSubmitting}
                  placeholder="Optional move-out or handover notes"
                  multiline
                  numberOfLines={3}
                  maxLength={STAY_NOTES_MAX_LENGTH}
                  errorText={notesError}
                  helperText="Leave unchanged to preserve existing stay notes, or edit/clear."
                />
              </>
            ) : null}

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
                  Important Financial & Stay Consequences
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Checkout permanently closes this active stay (stay history is preserved).
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Attached rent agreement lifecycle rules may automatically end an active agreement or cancel a draft agreement as of the checkout date.
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Existing security deposits and recorded payments stay linked to this closed stay.
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  • Checkout does not automatically settle deposits or reconcile unpaid balances.
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {canManagePayments
                    ? '• Review and settle any open deposit or payment adjustments separately after checkout.'
                    : '• Deposit settlement and owner-only financial reconciliation must be completed separately by the property owner.'}
                </AppText>
              </View>
            </View>

            {isLoadingPrecheck ? (
              <AppText variant="caption" color="textMuted">
                Checking linked rent agreement and deposit status...
              </AppText>
            ) : precheck?.status === 'ready' ? (
              <View
                style={[
                  styles.precheckCard,
                  {
                    backgroundColor: colors.infoSurface,
                    borderColor: colors.infoBorder,
                  },
                ]}>
                <AppText variant="label" color="info">
                  Linked Records on This Stay
                </AppText>
                {precheck.agreements.length > 0 ? (
                  precheck.agreements.map((agr) => (
                    <AppText
                      key={agr.id}
                      variant="caption"
                      color="textSecondary">
                      • Rent agreement ({agr.status}) starts{' '}
                      {formatIsoDateToIndian(agr.startDate)}
                      {agr.endDate
                        ? `, scheduled end ${formatIsoDateToIndian(agr.endDate)}`
                        : ''}
                      .
                    </AppText>
                  ))
                ) : (
                  <AppText variant="caption" color="textSecondary">
                    • No active or draft rent agreement found on this stay.
                  </AppText>
                )}
                {precheck.deposit ? (
                  <View style={styles.depositPrecheckWrap}>
                    <AppText variant="caption" color="textSecondary">
                      • Security deposit record status: {precheck.deposit.status}.
                      {precheck.deposit.status === 'open'
                        ? ' It will remain open on this stay for separate owner settlement (never auto-settled on checkout).'
                        : ' This deposit is already settled.'}
                    </AppText>
                    {onInspectDeposit ? (
                      <AppButton
                        label={
                          canManagePayments &&
                          precheck.deposit.status === 'open'
                            ? 'Open Deposit for Review / Settlement'
                            : 'Inspect Linked Security Deposit'
                        }
                        size="sm"
                        variant="outline"
                        disabled={isSubmitting}
                        onPress={() => {
                          const targetDepositId = precheck.deposit?.id;
                          if (!targetDepositId || isSubmitting) {
                            return;
                          }
                          onClose();
                          onInspectDeposit(targetDepositId);
                        }}
                      />
                    ) : null}
                  </View>
                ) : (
                  <AppText variant="caption" color="textSecondary">
                    • No security deposit record created for this stay.
                  </AppText>
                )}
              </View>
            ) : null}

            {agreementBeforeDateConflict ? (
              <View
                style={[
                  styles.banner,
                  {
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  },
                ]}>
                <AppIcon name="error" size="sm" color={colors.error} />
                <AppText variant="caption" color="error" style={styles.flexText}>
                  Checkout date ({formatIsoDateToIndian(checkOutDate.trim())}) precedes the linked rent agreement start date (
                  {formatIsoDateToIndian(agreementBeforeDateConflict.startDate)}
                  ). The database will reject checkout prior to the agreement start date.
                </AppText>
              </View>
            ) : null}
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
                  style={layout.isSmallPhone ? undefined : styles.footerBtn}
                />
                <AppButton
                  label="Review Checkout"
                  variant="primary"
                  disabled={isSubmitting}
                  onPress={handleReviewStep}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.footerBtn}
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
                  style={layout.isSmallPhone ? undefined : styles.footerBtn}
                />
                <AppButton
                  label="Confirm Checkout"
                  variant="danger"
                  loading={isSubmitting}
                  disabled={isSubmitting}
                  onPress={() => {
                    void handleConfirmCheckout();
                  }}
                  fullWidth={layout.isSmallPhone}
                  style={layout.isSmallPhone ? undefined : styles.footerBtn}
                />
              </>
            )}
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function StayCheckoutModal({
  visible,
  tenantName,
  stay,
  canManagePayments,
  onClose,
  onLoadPrecheck,
  onVacateStay,
  onInspectDeposit,
  onCheckedOut,
}: StayCheckoutModalProps) {
  if (!visible || !stay) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <StayCheckoutModalContent
        key={`checkout:${stay.id}:${stay.updatedAt}`}
        tenantName={tenantName}
        stay={stay}
        canManagePayments={canManagePayments}
        onClose={onClose}
        onLoadPrecheck={onLoadPrecheck}
        onVacateStay={onVacateStay}
        onInspectDeposit={onInspectDeposit}
        onCheckedOut={onCheckedOut}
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
  summaryBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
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
  bannerContent: {
    flex: 1,
    gap: Spacing.xs,
  },
  precheckCard: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  depositPrecheckWrap: {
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
  footerBtn: {
    flex: 1,
  },
});
