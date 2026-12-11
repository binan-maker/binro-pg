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
import type { TenantStayRecord } from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type { StayActionResult, StayRecord, UpdateActiveStayNotesInput } from '../types';
import {
  STAY_NOTES_MAX_LENGTH,
  validateActiveStayNotesInput,
} from '../validation';

export interface StayNotesModalProps {
  visible: boolean;
  stay: TenantStayRecord | null;
  onClose: () => void;
  onSaveNotes: (
    input: UpdateActiveStayNotesInput,
    currentStay: Pick<StayRecord, 'id' | 'status'> | null
  ) => Promise<StayActionResult<StayRecord>>;
  onSaved?: (reconciled: boolean) => void;
}

interface StayNotesModalContentProps {
  stay: TenantStayRecord;
  onClose: () => void;
  onSaveNotes: StayNotesModalProps['onSaveNotes'];
  onSaved?: (reconciled: boolean) => void;
}

function StayNotesModalContent({
  stay,
  onClose,
  onSaveNotes,
  onSaved,
}: StayNotesModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);

  const [notes, setNotes] = useState(stay.notes ?? '');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const handleSave = async () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }

    setFieldError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    const validation = validateActiveStayNotesInput(
      { stayId: stay.id, notes },
      { id: stay.id, status: stay.status }
    );
    if (!validation.isValid) {
      setFieldError(validation.fieldErrors.notes ?? validation.summaryError);
      setSubmitError(validation.summaryError);
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await onSaveNotes(
        { stayId: stay.id, notes: validation.value.notes },
        { id: stay.id, status: stay.status }
      );
      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguous(result.outcome === 'ambiguous');
        return;
      }
      onSaved?.(Boolean(result.reconciled));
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
        accessibilityLabel="Close stay notes dialog"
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
                Edit Active Stay Notes
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Blank or whitespace-only notes clear the stay note.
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
                  styles.errorBanner,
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

            <AppInput
              label="Active Stay Notes"
              value={notes}
              onChangeText={(next) => {
                setNotes(next);
                if (fieldError) setFieldError(undefined);
                if (submitError) setSubmitError(null);
              }}
              editable={!isSubmitting && stay.status === 'active'}
              placeholder="Optional check-in or room handover notes"
              multiline
              numberOfLines={4}
              maxLength={STAY_NOTES_MAX_LENGTH}
              errorText={fieldError}
              helperText={`Up to ${STAY_NOTES_MAX_LENGTH} characters (${notes.trim().length}/${STAY_NOTES_MAX_LENGTH}).`}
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
              style={layout.isSmallPhone ? undefined : styles.footerBtn}
            />
            <AppButton
              label="Save Notes"
              variant="primary"
              loading={isSubmitting}
              disabled={isSubmitting || stay.status !== 'active'}
              onPress={() => {
                void handleSave();
              }}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.footerBtn}
            />
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function StayNotesModal({
  visible,
  stay,
  onClose,
  onSaveNotes,
  onSaved,
}: StayNotesModalProps) {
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
      <StayNotesModalContent
        key={`stay-notes:${stay.id}:${stay.updatedAt}`}
        stay={stay}
        onClose={onClose}
        onSaveNotes={onSaveNotes}
        onSaved={onSaved}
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
    maxHeight: '85%',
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
  errorBanner: {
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
  footerBtn: {
    flex: 1,
  },
});
