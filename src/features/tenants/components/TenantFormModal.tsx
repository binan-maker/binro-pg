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
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type {
  CreateTenantInput,
  TenantActionResult,
  TenantRecord,
  UpdateTenantInput,
} from '../types';
import {
  EMERGENCY_CONTACT_NAME_MAX_LENGTH,
  TENANT_NAME_MAX_LENGTH,
  TENANT_NOTES_MAX_LENGTH,
  type TenantFormFieldName,
  validateTenantFormInput,
} from '../validation';

export type TenantFormModalConfig =
  | {
      mode: 'create';
    }
  | {
      mode: 'edit';
      tenant: TenantRecord;
    };

export interface TenantFormModalProps {
  visible: boolean;
  config: TenantFormModalConfig | null;
  onClose: () => void;
  onCreateTenant: (
    input: CreateTenantInput
  ) => Promise<TenantActionResult<TenantRecord>>;
  onUpdateTenant: (
    input: UpdateTenantInput
  ) => Promise<TenantActionResult<TenantRecord>>;
}

function getInitialValues(config: TenantFormModalConfig): {
  instanceKey: string;
  fullName: string;
  phone: string;
  alternatePhone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  notes: string;
} {
  if (config.mode === 'edit') {
    return {
      instanceKey: `edit:${config.tenant.id}:${config.tenant.updatedAt}`,
      fullName: config.tenant.fullName,
      phone: config.tenant.phoneE164 ?? '',
      alternatePhone: config.tenant.alternatePhoneE164 ?? '',
      emergencyContactName: config.tenant.emergencyContactName ?? '',
      emergencyContactPhone: config.tenant.emergencyContactPhoneE164 ?? '',
      notes: config.tenant.notes ?? '',
    };
  }
  return {
    instanceKey: 'create',
    fullName: '',
    phone: '',
    alternatePhone: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    notes: '',
  };
}

interface TenantFormModalContentProps {
  config: TenantFormModalConfig;
  onClose: () => void;
  onCreateTenant: TenantFormModalProps['onCreateTenant'];
  onUpdateTenant: TenantFormModalProps['onUpdateTenant'];
}

function TenantFormModalContent({
  config,
  onClose,
  onCreateTenant,
  onUpdateTenant,
}: TenantFormModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const submitGuardRef = useRef(false);
  const initial = getInitialValues(config);

  const [fullName, setFullName] = useState(initial.fullName);
  const [phone, setPhone] = useState(initial.phone);
  const [alternatePhone, setAlternatePhone] = useState(initial.alternatePhone);
  const [emergencyContactName, setEmergencyContactName] = useState(
    initial.emergencyContactName
  );
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(
    initial.emergencyContactPhone
  );
  const [notes, setNotes] = useState(initial.notes);

  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<TenantFormFieldName, string>>
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearFieldError = (field: TenantFormFieldName) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const handleSave = async () => {
    if (submitGuardRef.current || isSubmitting) {
      return;
    }

    setFieldErrors({});
    setSubmitError(null);

    const validation = validateTenantFormInput({
      fullName,
      phone,
      alternatePhone,
      emergencyContactName,
      emergencyContactPhone,
      notes,
    });

    if (!validation.isValid) {
      setFieldErrors(validation.fieldErrors);
      setSubmitError(validation.summaryError);
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const payload = {
        fullName: validation.value.fullName,
        phone: validation.value.phoneE164,
        alternatePhone: validation.value.alternatePhoneE164,
        emergencyContactName: validation.value.emergencyContactName,
        emergencyContactPhone: validation.value.emergencyContactPhoneE164,
        notes: validation.value.notes,
      };

      const res =
        config.mode === 'create'
          ? await onCreateTenant(payload)
          : await onUpdateTenant({
              tenantId: config.tenant.id,
              ...payload,
            });

      if (res.ok) {
        onClose();
      } else {
        setSubmitError(res.error);
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close tenant form"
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
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              maxWidth: layout.modalMaxWidth,
              padding: layout.modalCardPadding,
            },
          ]}>
          <View style={styles.headerRow}>
            <View style={styles.titleBlock}>
              <AppText variant="heading" color="textPrimary">
                {config.mode === 'create' ? 'Add Tenant' : 'Edit Tenant Profile'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {config.mode === 'create'
                  ? 'Save a resident profile for this property. Bed assignment is handled separately.'
                  : 'Update contact details, emergency contact, or operational notes.'}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close modal"
              disabled={isSubmitting}
              onPress={handleRequestClose}
              style={styles.closeButton}>
              <AppIcon name="close" size="md" color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}>
            {submitError ? (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  },
                ]}>
                <AppIcon name="error" size="sm" color={colors.error} />
                <AppText variant="caption" color="error" style={styles.flex}>
                  {submitError}
                </AppText>
              </View>
            ) : null}

            <AppInput
              label="Full Name"
              required
              placeholder="e.g. Rohan Sharma"
              value={fullName}
              onChangeText={(value) => {
                setFullName(value);
                clearFieldError('fullName');
              }}
              maxLength={TENANT_NAME_MAX_LENGTH}
              editable={!isSubmitting}
              errorText={fieldErrors.fullName}
              autoCapitalize="words"
            />

            <AppInput
              label="Primary Mobile Number"
              placeholder="e.g. 9876543210 or +919876543210"
              value={phone}
              onChangeText={(value) => {
                setPhone(value);
                clearFieldError('phone');
              }}
              keyboardType="phone-pad"
              editable={!isSubmitting}
              errorText={fieldErrors.phone}
              helperText="Optional. 10-digit Indian numbers are saved as +91XXXXXXXXXX."
            />

            <AppInput
              label="Alternate Mobile Number"
              placeholder="Optional secondary number"
              value={alternatePhone}
              onChangeText={(value) => {
                setAlternatePhone(value);
                clearFieldError('alternatePhone');
              }}
              keyboardType="phone-pad"
              editable={!isSubmitting}
              errorText={fieldErrors.alternatePhone}
            />

            <AppInput
              label="Emergency Contact Name"
              placeholder="e.g. Suresh Sharma (Father)"
              value={emergencyContactName}
              onChangeText={(value) => {
                setEmergencyContactName(value);
                clearFieldError('emergencyContactName');
              }}
              maxLength={EMERGENCY_CONTACT_NAME_MAX_LENGTH}
              editable={!isSubmitting}
              errorText={fieldErrors.emergencyContactName}
              autoCapitalize="words"
            />

            <AppInput
              label="Emergency Contact Phone"
              placeholder="e.g. 9811122233"
              value={emergencyContactPhone}
              onChangeText={(value) => {
                setEmergencyContactPhone(value);
                clearFieldError('emergencyContactPhone');
              }}
              keyboardType="phone-pad"
              editable={!isSubmitting}
              errorText={fieldErrors.emergencyContactPhone}
            />

            <AppInput
              label="Notes"
              placeholder="Optional ID verification note, employer/college, preferences..."
              value={notes}
              onChangeText={(value) => {
                setNotes(value);
                clearFieldError('notes');
              }}
              maxLength={TENANT_NOTES_MAX_LENGTH}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              editable={!isSubmitting}
              errorText={fieldErrors.notes}
              helperText="Max 1000 characters. Keep sensitive numbers out unless required operationally."
            />
          </ScrollView>

          <View
            style={[
              styles.actions,
              layout.isSmallPhone ? styles.actionsStacked : styles.actionsRow,
            ]}>
            <AppButton
              label="Cancel"
              variant="outline"
              disabled={isSubmitting}
              onPress={handleRequestClose}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.actionButton}
            />
            <AppButton
              label={config.mode === 'create' ? 'Save Tenant' : 'Save Changes'}
              variant="primary"
              loading={isSubmitting}
              disabled={isSubmitting}
              onPress={() => {
                void handleSave();
              }}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.actionButton}
            />
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function TenantFormModal({
  visible,
  config,
  onClose,
  onCreateTenant,
  onUpdateTenant,
}: TenantFormModalProps) {
  if (!visible || !config) {
    return null;
  }

  const initial = getInitialValues(config);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <TenantFormModalContent
        key={initial.instanceKey}
        config={config}
        onClose={onClose}
        onCreateTenant={onCreateTenant}
        onUpdateTenant={onUpdateTenant}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxHeight: '88%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  closeButton: {
    padding: Spacing.xs,
    marginRight: -Spacing.xs,
    marginTop: -Spacing.xs,
  },
  scrollArea: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  actions: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionsStacked: {
    flexDirection: 'column-reverse',
  },
  actionButton: {
    flex: 1,
  },
});
