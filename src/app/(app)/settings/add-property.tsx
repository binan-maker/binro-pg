import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ErrorState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import {
  type PropertyFormErrors,
  type PropertyFormInput,
  type PropertyManagementSnapshot,
  createPropertyManagementController,
  formatPropertyAddressSummary,
  resolveSingletonSettingsAdapter,
  validateAdditionalPropertyForm,
} from '@/features/settings';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

const EMPTY_FORM: PropertyFormInput = {
  propertyName: '',
  addressLine: '',
  locality: '',
  city: '',
  state: '',
  postalCode: '',
};

export default function AddPropertyScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { user, isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    refreshAccess,
    switchActiveProperty,
  } = useAccess();
  const permissions = usePermissions();
  const { refreshStatus: refreshOnboardingStatus } = useOnboarding();

  const [controller] = useState(() =>
    createPropertyManagementController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [snapshot, setSnapshot] = useState<PropertyManagementSnapshot>(() =>
    controller.getSnapshot()
  );

  const [form, setForm] = useState<PropertyFormInput>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<PropertyFormErrors>({});
  const [isSwitchingToNew, setIsSwitchingToNew] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const submitBusyRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const canCreateAdditionalProperty =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerUserId = canCreateAdditionalProperty ? (user?.id ?? null) : null;
  const ownerPropertyId = canCreateAdditionalProperty
    ? activeProperty.id
    : null;

  useEffect(() => {
    controller.setContext({
      userId: ownerUserId,
      activePropertyId: ownerPropertyId,
      canManageActiveProperty: Boolean(ownerUserId && ownerPropertyId),
      canCreateProperty: Boolean(ownerUserId && ownerPropertyId),
      loadCurrentProperty: false,
      loadArchivedProperties: false,
    });
  }, [controller, ownerPropertyId, ownerUserId]);

  const updateField = (key: keyof PropertyFormInput, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    controller.clearFeedback();
  };

  const handleCreate = async () => {
    if (submitBusyRef.current || snapshot.isCreatingProperty) {
      return;
    }

    const validation = validateAdditionalPropertyForm(form);
    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSwitchError(null);
    submitBusyRef.current = true;
    try {
      const previousActiveId = ownerPropertyId;
      const outcome = await controller.createAdditionalProperty(form);
      if (outcome.ok) {
        setForm(EMPTY_FORM);
        await Promise.allSettled([
          refreshAccess({
            forceFresh: true,
            preferredPropertyId: previousActiveId ?? outcome.property.id,
          }),
          refreshOnboardingStatus(),
        ]);
      }
    } finally {
      submitBusyRef.current = false;
    }
  };

  const handleSwitchToCreated = async () => {
    const created = snapshot.createdProperty;
    if (!created || isSwitchingToNew) {
      return;
    }
    setSwitchError(null);
    setIsSwitchingToNew(true);
    try {
      const result = await switchActiveProperty(created.id);
      if (result.ok) {
        controller.clearCreatedProperty();
        router.replace(APP_ROUTES.HOME);
      } else {
        setSwitchError(result.error);
      }
    } finally {
      setIsSwitchingToNew(false);
    }
  };

  const handleKeepCurrent = () => {
    controller.clearCreatedProperty();
    router.replace(APP_ROUTES.SETTINGS);
  };

  if (!canCreateAdditionalProperty) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Add Another Property"
            subtitle="Owner access required"
            showBack
          />
        }>
        <ErrorState
          title="Owner access required"
          message="Only existing property owners can create additional PG properties."
        />
      </ScreenContainer>
    );
  }

  const created = snapshot.createdProperty;
  const feedback = snapshot.feedback;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Add Another Property"
          subtitle="Expand your BinRo PG portfolio"
          showBack
          rightAction={<StatusBadge label="Owner" tone="success" />}
        />
      }>
      {created ? (
        <SurfaceCard style={styles.successCard}>
          <View
            style={[
              styles.successIcon,
              { backgroundColor: colors.successSurface },
            ]}>
            <AppIcon name="check" size="lg" color={colors.success} />
          </View>

          <View style={styles.successHeader}>
            <StatusBadge label="Property Created" tone="success" />
            <AppText variant="heading" color="textPrimary">
              {created.name}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {formatPropertyAddressSummary(created)}
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.metaSummary}>
            <AppText variant="caption" color="textSecondary">
              Currency: {created.currencyCode} · Timezone: {created.timezone}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Your active workspace is still set to{' '}
              {activeProperty?.name ?? 'your current property'}. Choose how you
              want to continue:
            </AppText>
          </SurfaceCard>

          {switchError ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                },
              ]}>
              <AppIcon name="error" size="sm" color={colors.error} />
              <AppText
                variant="caption"
                color="textPrimary"
                style={styles.bannerText}>
                {switchError}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actionStack}>
            <AppButton
              label={
                isSwitchingToNew
                  ? 'Switching Property...'
                  : `Switch to ${created.name}`
              }
              leadingIcon="building"
              loading={isSwitchingToNew}
              disabled={isSwitchingToNew}
              fullWidth
              onPress={() => {
                void handleSwitchToCreated();
              }}
            />

            <AppButton
              label={`Keep ${activeProperty?.name ?? 'Current Property'}`}
              variant="outline"
              disabled={isSwitchingToNew}
              fullWidth
              onPress={handleKeepCurrent}
            />
          </View>
        </SurfaceCard>
      ) : (
        <>
          <SurfaceCard subtle style={styles.infoCard}>
            <View style={styles.infoRow}>
              <AppIcon name="info" size="sm" color={colors.primary} />
              <AppText
                variant="caption"
                color="textSecondary"
                style={styles.bannerText}>
                The new property will be registered under your owner account
                with currency INR and timezone Asia/Kolkata. Your current
                property ({activeProperty.name}) stays active until you choose
                to switch.
              </AppText>
            </View>
          </SurfaceCard>

          {feedback ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor:
                    feedback.tone === 'warning'
                      ? colors.warningSurface
                      : feedback.tone === 'success'
                        ? colors.successSurface
                        : colors.errorSurface,
                  borderColor:
                    feedback.tone === 'warning'
                      ? colors.warningBorder
                      : feedback.tone === 'success'
                        ? colors.successBorder
                        : colors.errorBorder,
                },
              ]}>
              <AppIcon
                name={
                  feedback.tone === 'warning'
                    ? 'warning'
                    : feedback.tone === 'success'
                      ? 'check'
                      : 'error'
                }
                size="sm"
                color={
                  feedback.tone === 'warning'
                    ? colors.warning
                    : feedback.tone === 'success'
                      ? colors.success
                      : colors.error
                }
              />
              <AppText
                variant="caption"
                color="textPrimary"
                style={styles.bannerText}>
                {feedback.message}
              </AppText>
            </View>
          ) : null}

          <SectionHeader
            title="New Property Details"
            subtitle="Reuses standard BinRo PG property validation"
          />

          <SurfaceCard style={styles.formCard}>
            <AppInput
              label="Property Name"
              required
              value={form.propertyName}
              placeholder="e.g., BinRo Residency HSR Layout"
              autoCapitalize="words"
              maxLength={120}
              editable={!snapshot.isCreatingProperty}
              errorText={fieldErrors.propertyName}
              onChangeText={(value) => updateField('propertyName', value)}
            />

            <AppInput
              label="Address Line"
              required
              value={form.addressLine}
              placeholder="Street address, building number, landmark"
              autoCapitalize="sentences"
              maxLength={240}
              editable={!snapshot.isCreatingProperty}
              errorText={fieldErrors.addressLine}
              onChangeText={(value) => updateField('addressLine', value)}
            />

            <AppInput
              label="Area / Locality"
              value={form.locality}
              placeholder="e.g., Sector 2, HSR Layout (optional)"
              autoCapitalize="words"
              maxLength={120}
              editable={!snapshot.isCreatingProperty}
              errorText={fieldErrors.locality}
              onChangeText={(value) => updateField('locality', value)}
            />

            <View
              style={[
                styles.twoCol,
                layout.isSmallPhone && styles.twoColStacked,
              ]}>
              <AppInput
                label="City"
                required
                value={form.city}
                placeholder="e.g., Bengaluru"
                autoCapitalize="words"
                maxLength={120}
                editable={!snapshot.isCreatingProperty}
                errorText={fieldErrors.city}
                containerStyle={
                  layout.isSmallPhone ? styles.colItemFull : styles.colItem
                }
                onChangeText={(value) => updateField('city', value)}
              />
              <AppInput
                label="State"
                required
                value={form.state}
                placeholder="e.g., Karnataka"
                autoCapitalize="words"
                maxLength={120}
                editable={!snapshot.isCreatingProperty}
                errorText={fieldErrors.state}
                containerStyle={
                  layout.isSmallPhone ? styles.colItemFull : styles.colItem
                }
                onChangeText={(value) => updateField('state', value)}
              />
            </View>

            <AppInput
              label="Postal / PIN Code"
              required
              value={form.postalCode}
              placeholder="e.g., 560102"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              editable={!snapshot.isCreatingProperty}
              errorText={fieldErrors.postalCode}
              helperText="Supports 6-digit Indian PIN codes and flexible postal codes (3–20 characters)."
              onChangeText={(value) => updateField('postalCode', value)}
            />

            <AppButton
              label={
                snapshot.isCreatingProperty
                  ? 'Creating Property...'
                  : 'Create Property'
              }
              leadingIcon="add"
              loading={snapshot.isCreatingProperty}
              disabled={snapshot.isCreatingProperty}
              fullWidth
              onPress={() => {
                void handleCreate();
              }}
            />
          </SurfaceCard>
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  infoCard: {
    gap: Spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  formCard: {
    gap: Spacing.md,
  },
  twoCol: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  twoColStacked: {
    flexDirection: 'column',
  },
  colItem: {
    flex: 1,
  },
  colItemFull: {
    width: '100%',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerText: {
    flex: 1,
  },
  successCard: {
    gap: Spacing.lg,
  },
  successIcon: {
    width: 48,
    height: 48,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  successHeader: {
    gap: Spacing.xs,
  },
  metaSummary: {
    gap: Spacing.xs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
});
