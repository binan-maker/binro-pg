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
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type {
  AddAgreementTermInput,
  AgreementActionResult,
  AgreementBundle,
  PersistedRentAgreementTerm,
  UpdateDraftTermInput,
} from '../types';
import {
  AGREEMENT_TERM_NOTES_MAX_LENGTH,
  validateAddAgreementTermInput,
  validateUpdateDraftTermInput,
} from '../validation';
import { AgreementDateField } from './AgreementDateField';

export type AgreementTermModalConfig =
  | {
      mode: 'add';
      bundle: AgreementBundle;
    }
  | {
      mode: 'edit_draft';
      bundle: AgreementBundle;
      term: PersistedRentAgreementTerm;
    };

export interface AgreementTermModalProps {
  visible: boolean;
  config: AgreementTermModalConfig | null;
  onClose: () => void;
  onAddTerm: (
    input: AddAgreementTermInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  onUpdateDraftTerm: (
    input: UpdateDraftTermInput
  ) => Promise<AgreementActionResult<AgreementBundle>>;
  onSuccess?: (message: string) => void;
}

interface AgreementTermModalContentProps {
  config: AgreementTermModalConfig;
  onClose: () => void;
  onAddTerm: AgreementTermModalProps['onAddTerm'];
  onUpdateDraftTerm: AgreementTermModalProps['onUpdateDraftTerm'];
  onSuccess?: AgreementTermModalProps['onSuccess'];
}

function AgreementTermModalContent({
  config,
  onClose,
  onAddTerm,
  onUpdateDraftTerm,
  onSuccess,
}: AgreementTermModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const todayIst = getTodayIndianIsoDate();
  const agreement = config.bundle.agreement;

  const isEditDraft = config.mode === 'edit_draft';
  const latestTerm =
    config.bundle.terms[config.bundle.terms.length - 1] ?? null;

  const [effectiveFrom, setEffectiveFrom] = useState(
    isEditDraft ? config.term.effectiveFrom : todayIst
  );
  const [rentRupeesInput, setRentRupeesInput] = useState(
    isEditDraft
      ? formatPaiseForInput(config.term.rentAmountPaise)
      : latestTerm
        ? formatPaiseForInput(latestTerm.rentAmountPaise)
        : ''
  );
  const [notes, setNotes] = useState(
    isEditDraft ? config.term.notes ?? '' : ''
  );

  const [effectiveFromError, setEffectiveFromError] = useState<
    string | undefined
  >(undefined);
  const [rentError, setRentError] = useState<string | undefined>(undefined);
  const [notesError, setNotesError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const parsedPreview = parseRupeesToPaise(rentRupeesInput, {
    allowZero: false,
    fieldLabel: 'Rent amount',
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

    setEffectiveFromError(undefined);
    setRentError(undefined);
    setNotesError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    if (config.mode === 'add') {
      const input: AddAgreementTermInput = {
        agreementId: agreement.id,
        effectiveFrom,
        rentRupeesInput,
        notes,
      };
      const validation = validateAddAgreementTermInput(
        input,
        agreement,
        config.bundle.terms
      );
      if (!validation.isValid) {
        setEffectiveFromError(validation.fieldErrors.effectiveFrom);
        setRentError(validation.fieldErrors.rentRupeesInput);
        setNotesError(validation.fieldErrors.notes);
        setSubmitError(validation.summaryError);
        return;
      }

      submitGuardRef.current = true;
      setIsSubmitting(true);
      try {
        const res = await onAddTerm(input);
        if (!res.ok) {
          setSubmitError(res.error);
          setIsAmbiguous(res.outcome === 'ambiguous');
          return;
        }
        onSuccess?.(
          agreement.status === 'active'
            ? `Added rent term ${formatPaiseInr(validation.value.rentAmountPaise)} from ${validation.value.effectiveFrom}. Regenerate billing periods to reflect this rate change.`
            : `Added draft rent term ${formatPaiseInr(validation.value.rentAmountPaise)} from ${validation.value.effectiveFrom}.`
        );
        onClose();
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    const editInput: UpdateDraftTermInput = {
      agreementId: agreement.id,
      termId: config.term.id,
      effectiveFrom,
      rentRupeesInput,
      notes,
    };
    const validation = validateUpdateDraftTermInput(
      editInput,
      agreement,
      config.bundle.terms
    );
    if (!validation.isValid) {
      setEffectiveFromError(validation.fieldErrors.effectiveFrom);
      setRentError(validation.fieldErrors.rentRupeesInput);
      setNotesError(validation.fieldErrors.notes);
      setSubmitError(validation.summaryError);
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onUpdateDraftTerm(editInput);
      if (!res.ok) {
        setSubmitError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }
      onSuccess?.(
        res.reconciled
          ? 'Draft rent term confirmed after connection recovery.'
          : 'Draft rent term updated.'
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
        accessibilityLabel="Close rent term dialog"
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
                {isEditDraft ? 'Edit Draft Rent Term' : 'Add Versioned Rent Term'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {agreement.agreementNumber ?? 'Rent Agreement'} ·{' '}
                {agreement.billingCycle.toUpperCase()}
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
                styles.banner,
                {
                  backgroundColor: colors.infoSurface,
                  borderColor: colors.infoBorder,
                },
              ]}>
              <AppIcon name="info" size="sm" color={colors.info} />
              <AppText variant="caption" color="info" style={styles.flexText}>
                {isEditDraft
                  ? 'Draft terms can be adjusted freely before activation. At least one term must cover the agreement start date.'
                  : agreement.status === 'active'
                    ? 'Existing rent terms remain locked in history. Adding a versioned term takes effect from the chosen date; regenerate billing periods afterwards to update saved charges.'
                    : 'Each term applies inclusively from its effective date until the day before the next term.'}
              </AppText>
            </View>

            <AgreementDateField
              label="Effective From (Inclusive)"
              required
              value={effectiveFrom}
              onChangeText={(next) => {
                setEffectiveFrom(next);
                if (effectiveFromError) setEffectiveFromError(undefined);
                if (submitError) setSubmitError(null);
              }}
              editable={!isSubmitting}
              errorText={effectiveFromError}
              helperText={`Must be on or after ${agreement.startDate}${agreement.endDate ? ` and not after ${agreement.endDate}` : ''}`}
              presets={[
                { label: 'Today (IST)', isoDate: todayIst },
                { label: 'Agreement Start', isoDate: agreement.startDate },
              ]}
            />

            <AppInput
              label={
                agreement.billingCycle === 'monthly'
                  ? 'Monthly Rent Amount (INR)'
                  : 'Daily Rent Amount (INR)'
              }
              required
              value={rentRupeesInput}
              onChangeText={(next) => {
                setRentRupeesInput(next);
                if (rentError) setRentError(undefined);
                if (submitError) setSubmitError(null);
              }}
              editable={!isSubmitting}
              keyboardType="decimal-pad"
              placeholder={agreement.billingCycle === 'monthly' ? '9500' : '500'}
              errorText={rentError}
              helperText={
                parsedPreview.ok
                  ? `Exact rate: ${formatPaiseInr(parsedPreview.paise)} (${parsedPreview.paise} paise)`
                  : 'Enter a positive INR amount with up to 2 decimal places.'
              }
            />

            <AppInput
              label="Term Notes (Optional)"
              value={notes}
              onChangeText={(next) => {
                setNotes(next);
                if (notesError) setNotesError(undefined);
              }}
              editable={!isSubmitting}
              multiline
              numberOfLines={2}
              maxLength={AGREEMENT_TERM_NOTES_MAX_LENGTH}
              placeholder="Optional reason (e.g. Annual rent revision, room upgrade)"
              errorText={notesError}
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
              label={isEditDraft ? 'Save Term' : 'Add Versioned Term'}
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

export function AgreementTermModal({
  visible,
  config,
  onClose,
  onAddTerm,
  onUpdateDraftTerm,
  onSuccess,
}: AgreementTermModalProps) {
  if (!visible || !config) {
    return null;
  }

  const key =
    config.mode === 'add'
      ? `add-term:${config.bundle.agreement.id}:${config.bundle.terms.length}`
      : `edit-term:${config.term.id}:${config.term.effectiveFrom}`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <AgreementTermModalContent
        key={key}
        config={config}
        onClose={onClose}
        onAddTerm={onAddTerm}
        onUpdateDraftTerm={onUpdateDraftTerm}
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
  flexBtn: {
    flex: 1,
  },
});
