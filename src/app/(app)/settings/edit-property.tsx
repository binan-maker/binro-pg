import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { useAuth } from '@/features/auth';
import {
  type OwnedPropertyRecord,
  type PropertyFormErrors,
  type PropertyFormInput,
  type PropertyManagementSnapshot,
  type SettingsActionFeedback,
  createPropertyManagementController,
  propertyRecordToFormInput,
  resolveSingletonSettingsAdapter,
  validatePropertyEditForm,
} from '@/features/settings';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

interface FeedbackBannerProps {
  feedback: SettingsActionFeedback;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

function FeedbackBanner({
  feedback,
  onRefresh,
  isRefreshing = false,
}: FeedbackBannerProps) {
  const { colors } = useTheme();
  const palette =
    feedback.tone === 'success'
      ? {
          bg: colors.successSurface,
          border: colors.successBorder,
          icon: colors.success,
          name: 'check' as const,
        }
      : feedback.tone === 'warning'
        ? {
            bg: colors.warningSurface,
            border: colors.warningBorder,
            icon: colors.warning,
            name: 'warning' as const,
          }
        : feedback.tone === 'info'
          ? {
              bg: colors.infoSurface,
              border: colors.infoBorder,
              icon: colors.info,
              name: 'info' as const,
            }
          : {
              bg: colors.errorSurface,
              border: colors.errorBorder,
              icon: colors.error,
              name: 'error' as const,
            };

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}>
      <View style={styles.bannerRow}>
        <AppIcon name={palette.name} size="sm" color={palette.icon} />
        <AppText variant="caption" color="textPrimary" style={styles.bannerText}>
          {feedback.message}
        </AppText>
      </View>
      {feedback.isAmbiguous && onRefresh ? (
        <AppButton
          label={isRefreshing ? 'Refreshing...' : 'Refresh Property'}
          variant="outline"
          size="sm"
          disabled={isRefreshing}
          onPress={onRefresh}
        />
      ) : null}
    </View>
  );
}

interface PropertyEditFormProps {
  property: OwnedPropertyRecord;
  isBusy: boolean;
  isSaving: boolean;
  onClearFeedback: () => void;
  onSave: (input: PropertyFormInput) => Promise<void>;
}

function PropertyEditForm({
  property,
  isBusy,
  isSaving,
  onClearFeedback,
  onSave,
}: PropertyEditFormProps) {
  const layout = useResponsiveLayout();
  const initialValues = propertyRecordToFormInput(property);
  const [form, setForm] = useState<PropertyFormInput>(initialValues);
  const [fieldErrors, setFieldErrors] = useState<PropertyFormErrors>({});
  const submitBusyRef = useRef(false);

  const normalizeField = (value: string) => value.trim().replace(/\s+/g, ' ');
  const hasChanges =
    normalizeField(form.propertyName) !==
      normalizeField(initialValues.propertyName) ||
    normalizeField(form.addressLine) !==
      normalizeField(initialValues.addressLine) ||
    normalizeField(form.locality) !== normalizeField(initialValues.locality) ||
    normalizeField(form.city) !== normalizeField(initialValues.city) ||
    normalizeField(form.state) !== normalizeField(initialValues.state) ||
    normalizeField(form.postalCode) !==
      normalizeField(initialValues.postalCode);

  const updateField = (key: keyof PropertyFormInput, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    onClearFeedback();
  };

  const handleSave = async () => {
    if (submitBusyRef.current || isBusy) {
      return;
    }

    const validation = validatePropertyEditForm(form);
    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    submitBusyRef.current = true;
    try {
      await onSave(form);
    } finally {
      submitBusyRef.current = false;
    }
  };

  return (
    <SurfaceCard style={styles.formCard}>
      <AppInput
        label="Property Name"
        required
        value={form.propertyName}
        placeholder="e.g., BinRo Residency Koramangala"
        autoCapitalize="words"
        maxLength={120}
        editable={!isBusy}
        errorText={fieldErrors.propertyName}
        onChangeText={(value) => updateField('propertyName', value)}
      />

      <AppInput
        label="Address Line"
        value={form.addressLine}
        placeholder="Street address, building number, landmark"
        autoCapitalize="sentences"
        maxLength={240}
        editable={!isBusy}
        errorText={fieldErrors.addressLine}
        helperText="Optional when editing an existing property."
        onChangeText={(value) => updateField('addressLine', value)}
      />

      <AppInput
        label="Area / Locality"
        value={form.locality}
        placeholder="e.g., BTM Layout 2nd Stage"
        autoCapitalize="words"
        maxLength={120}
        editable={!isBusy}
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
          value={form.city}
          placeholder="e.g., Bengaluru"
          autoCapitalize="words"
          maxLength={120}
          editable={!isBusy}
          errorText={fieldErrors.city}
          containerStyle={
            layout.isSmallPhone ? styles.colItemFull : styles.colItem
          }
          onChangeText={(value) => updateField('city', value)}
        />
        <AppInput
          label="State"
          value={form.state}
          placeholder="e.g., Karnataka"
          autoCapitalize="words"
          maxLength={120}
          editable={!isBusy}
          errorText={fieldErrors.state}
          containerStyle={
            layout.isSmallPhone ? styles.colItemFull : styles.colItem
          }
          onChangeText={(value) => updateField('state', value)}
        />
      </View>

      <AppInput
        label="Postal / PIN Code"
        value={form.postalCode}
        placeholder="e.g., 560029"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={20}
        editable={!isBusy}
        errorText={fieldErrors.postalCode}
        helperText="Flexible format: 3–20 letters, numbers, spaces, or hyphens."
        onChangeText={(value) => updateField('postalCode', value)}
      />

      <AppButton
        label={isSaving ? 'Saving Property...' : 'Save Property Details'}
        loading={isSaving}
        disabled={isBusy || !hasChanges}
        fullWidth
        onPress={() => {
          void handleSave();
        }}
      />
    </SurfaceCard>
  );
}

export default function EditPropertyScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { user, isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    properties,
    refreshAccess,
  } = useAccess();
  const permissions = usePermissions();

  const [controller] = useState(() =>
    createPropertyManagementController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [snapshot, setSnapshot] = useState<PropertyManagementSnapshot>(() =>
    controller.getSnapshot()
  );
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const [confirmArchivePropertyId, setConfirmArchivePropertyId] = useState<
    string | null
  >(null);
  const archiveBusyRef = useRef(false);
  const wasBlurredRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const canManageActiveProperty =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerUserId = canManageActiveProperty ? (user?.id ?? null) : null;
  const ownerPropertyId = canManageActiveProperty ? activeProperty.id : null;

  useEffect(() => {
    controller.setContext({
      userId: ownerUserId,
      activePropertyId: ownerPropertyId,
      canManageActiveProperty: Boolean(ownerUserId && ownerPropertyId),
      canCreateProperty: Boolean(ownerUserId && ownerPropertyId),
      loadCurrentProperty: Boolean(ownerUserId && ownerPropertyId),
      loadArchivedProperties: false,
    });
    if (ownerUserId && ownerPropertyId) {
      void controller.loadArchiveEligibility(ownerPropertyId);
    }
  }, [controller, ownerPropertyId, ownerUserId]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && ownerUserId && ownerPropertyId) {
        wasBlurredRef.current = false;
        void Promise.all([
          controller.refreshCurrentProperty(),
          controller.loadArchiveEligibility(ownerPropertyId),
        ]);
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [controller, ownerPropertyId, ownerUserId])
  );

  const isArchiving = snapshot.mutatingStatusAction === 'archive';
  const isBusy = snapshot.isSavingDetails || isArchiving;

  const handlePullRefresh = useCallback(async () => {
    if (!ownerPropertyId || isBusy) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await Promise.all([
        controller.refreshCurrentProperty(),
        controller.loadArchiveEligibility(ownerPropertyId),
      ]);
    } finally {
      setIsRefreshingPull(false);
    }
  }, [controller, isBusy, ownerPropertyId]);

  const handleSaveDetails = useCallback(
    async (input: PropertyFormInput) => {
      if (!ownerPropertyId) {
        return;
      }
      const outcome = await controller.updatePropertyDetails(
        ownerPropertyId,
        input
      );
      if (outcome.ok) {
        try {
          await refreshAccess({
            forceFresh: true,
            preferredPropertyId: outcome.property.id,
          });
        } catch {
          // Confirmed DB update remains authoritative.
        }
      }
    },
    [controller, ownerPropertyId, refreshAccess]
  );

  const otherActivePropertiesCount = ownerPropertyId
    ? properties.filter((item) => item.id !== ownerPropertyId).length
    : 0;

  const handleConfirmArchive = async () => {
    const targetId = confirmArchivePropertyId;
    setConfirmArchivePropertyId(null);
    if (!targetId || !ownerPropertyId || targetId !== ownerPropertyId) {
      return;
    }
    if (archiveBusyRef.current || isBusy) {
      return;
    }
    archiveBusyRef.current = true;
    try {
      const outcome = await controller.archiveProperty(targetId);
      if (outcome.ok) {
        try {
          await refreshAccess({
            forceFresh: true,
            preferredPropertyId: null,
          });
        } catch {
          // Confirmed DB archival remains authoritative.
        }
        if (otherActivePropertiesCount > 0) {
          router.replace(APP_ROUTES.SETTINGS);
        }
      }
    } finally {
      archiveBusyRef.current = false;
    }
  };

  if (!canManageActiveProperty) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Edit Property"
            subtitle="Owner access required"
            showBack
          />
        }>
        <ErrorState
          title="Owner access required"
          message="Only the active property owner can edit or archive property configuration."
        />
      </ScreenContainer>
    );
  }

  const currentProperty = snapshot.currentProperty;
  const eligibility = snapshot.archiveEligibility;
  const isDialogVisible =
    confirmArchivePropertyId !== null &&
    currentProperty !== null &&
    confirmArchivePropertyId === currentProperty.id;

  const isInitialLoading =
    snapshot.detailLoadStatus === 'loading' && currentProperty === null;
  const isInitialError =
    snapshot.detailLoadStatus === 'error' && currentProperty === null;

  const canInitiateArchive =
    Boolean(currentProperty) &&
    currentProperty?.status === 'active' &&
    snapshot.eligibilityStatus === 'loaded' &&
    Boolean(eligibility?.canArchive) &&
    !isBusy;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Edit Property"
          subtitle={activeProperty.name}
          showBack
          rightAction={<StatusBadge label="Owner" tone="success" />}
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingPull}
          onRefresh={() => {
            void handlePullRefresh();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }>
      {snapshot.feedback ? (
        <FeedbackBanner
          feedback={snapshot.feedback}
          isRefreshing={snapshot.detailLoadStatus === 'loading'}
          onRefresh={() => {
            void handlePullRefresh();
          }}
        />
      ) : null}

      {isInitialLoading ? (
        <LoadingState title="Loading property details..." />
      ) : isInitialError ? (
        <ErrorState
          title="Unable to load property details"
          message={
            snapshot.detailError ??
            'Could not load this property from the server. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void controller.refreshCurrentProperty();
          }}
        />
      ) : currentProperty ? (
        <>
          <SectionHeader
            title="Property Details"
            subtitle="Changes apply immediately across your active workspace after confirmation"
          />

          <PropertyEditForm
            key={`${currentProperty.id}:${currentProperty.updatedAt}`}
            property={currentProperty}
            isBusy={isBusy}
            isSaving={snapshot.isSavingDetails}
            onClearFeedback={() => controller.clearFeedback()}
            onSave={handleSaveDetails}
          />

          <SectionHeader
            title="Locked Configuration"
            subtitle="Fixed property settings preserved for financial consistency"
          />
          <SurfaceCard subtle style={styles.metaCard}>
            <View style={styles.metaGrid}>
              <View
                style={[
                  styles.metaItem,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Country
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {currentProperty.countryCode}
                </AppText>
              </View>
              <View
                style={[
                  styles.metaItem,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Currency
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {currentProperty.currencyCode}
                </AppText>
              </View>
              <View
                style={[
                  styles.metaItem,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Timezone
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {currentProperty.timezone}
                </AppText>
              </View>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.divider }]} />
            <View style={styles.bannerRow}>
              <AppIcon name="lock" size="sm" color={colors.textSecondary} />
              <AppText
                variant="caption"
                color="textSecondary"
                style={styles.bannerText}>
                Ownership, currency, and timezone cannot be modified from this
                screen.
              </AppText>
            </View>
          </SurfaceCard>

          <SectionHeader
            title="Archive Property"
            subtitle="Hide an inactive property without deleting historical records"
          />
          <SurfaceCard style={styles.archiveCard}>
            <View style={styles.archiveHeader}>
              <View style={styles.archiveTitleBlock}>
                <AppText variant="subheading" color="textPrimary">
                  Archive {currentProperty.name}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Archiving removes the property from active operations and
                  switches your workspace safely. Rooms, tenants, stays, rent
                  agreements, payments, deposits, and audit history are never
                  deleted.
                </AppText>
              </View>
              <StatusBadge
                label={
                  currentProperty.status === 'active' ? 'Active' : 'Archived'
                }
                tone={currentProperty.status === 'active' ? 'success' : 'warning'}
              />
            </View>

            <SurfaceCard subtle style={styles.eligibilityCard}>
              <View style={styles.eligibilityHeader}>
                <AppText variant="label" color="textPrimary">
                  Pre-Archive Safety Check
                </AppText>
                <AppButton
                  label={
                    snapshot.eligibilityStatus === 'loading'
                      ? 'Checking...'
                      : 'Refresh Check'
                  }
                  variant="ghost"
                  size="sm"
                  disabled={
                    snapshot.eligibilityStatus === 'loading' || isBusy
                  }
                  onPress={() => {
                    if (ownerPropertyId) {
                      void controller.loadArchiveEligibility(ownerPropertyId);
                    }
                  }}
                />
              </View>

              {snapshot.eligibilityStatus === 'loading' && !eligibility ? (
                <AppText variant="caption" color="textSecondary">
                  Checking active stays, active rent agreements, and open
                  security deposits...
                </AppText>
              ) : snapshot.eligibilityStatus === 'error' ? (
                <View style={styles.eligibilityError}>
                  <AppText variant="caption" color="error">
                    {snapshot.eligibilityError ??
                      'Unable to verify active records. Archival stays disabled until safety checks succeed.'}
                  </AppText>
                </View>
              ) : eligibility ? (
                <>
                  <View style={styles.countsRow}>
                    <View
                      style={[
                        styles.countCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Active Stays
                      </AppText>
                      <AppText
                        variant="subheading"
                        color={
                          eligibility.activeStayCount > 0
                            ? 'error'
                            : 'textPrimary'
                        }
                        tabularNums>
                        {eligibility.activeStayCount}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.countCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Active Agreements
                      </AppText>
                      <AppText
                        variant="subheading"
                        color={
                          eligibility.activeAgreementCount > 0
                            ? 'error'
                            : 'textPrimary'
                        }
                        tabularNums>
                        {eligibility.activeAgreementCount}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.countCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Open Deposits
                      </AppText>
                      <AppText
                        variant="subheading"
                        color={
                          eligibility.openDepositCount > 0
                            ? 'error'
                            : 'textPrimary'
                        }
                        tabularNums>
                        {eligibility.openDepositCount}
                      </AppText>
                    </View>
                  </View>

                  {eligibility.canArchive ? (
                    <View style={styles.bannerRow}>
                      <AppIcon name="check" size="sm" color={colors.success} />
                      <AppText
                        variant="caption"
                        color="textSecondary"
                        style={styles.bannerText}>
                        No active stays, active rent agreements, or open
                        security deposits detected. This property is eligible to
                        archive.
                      </AppText>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.blockerBox,
                        {
                          backgroundColor: colors.warningSurface,
                          borderColor: colors.warningBorder,
                        },
                      ]}>
                      <AppText variant="label" color="textPrimary">
                        Archival blocked until resolved:
                      </AppText>
                      {eligibility.blockingReasons.map((reason) => (
                        <View key={reason} style={styles.bannerRow}>
                          <AppIcon
                            name="warning"
                            size="sm"
                            color={colors.warning}
                          />
                          <AppText
                            variant="caption"
                            color="textPrimary"
                            style={styles.bannerText}>
                            {reason}
                          </AppText>
                        </View>
                      ))}
                      <AppText variant="caption" color="textSecondary">
                        BinRo PG never automatically terminates stays or refunds
                        deposits. Close them from Tenants and Deposits first.
                      </AppText>
                    </View>
                  )}
                </>
              ) : null}
            </SurfaceCard>

            <AppButton
              label={isArchiving ? 'Archiving Property...' : 'Archive Property'}
              variant="danger"
              leadingIcon="warning"
              loading={isArchiving}
              disabled={!canInitiateArchive}
              fullWidth
              onPress={() => {
                controller.clearFeedback();
                setConfirmArchivePropertyId(currentProperty.id);
              }}
            />

            {otherActivePropertiesCount === 0 ? (
              <AppText variant="caption" color="textSecondary">
                This is your only active property. After archiving, you can
                reactivate it anytime from the Property Access screen.
              </AppText>
            ) : (
              <AppText variant="caption" color="textSecondary">
                You have {otherActivePropertiesCount} other active{' '}
                {otherActivePropertiesCount === 1 ? 'property' : 'properties'}.
                Your workspace will switch automatically after archiving, and
                you can reactivate this property later under Archived
                Properties.
              </AppText>
            )}
          </SurfaceCard>
        </>
      ) : null}

      <ConfirmDialog
        visible={isDialogVisible}
        title="Archive This Property?"
        message={
          currentProperty
            ? `${currentProperty.name} will be marked archived and removed from active property lists. All historical rooms, tenants, stays, agreements, payments, security deposits, and audit logs will remain preserved. You can reactivate it later without data loss.`
            : ''
        }
        confirmLabel="Archive Property"
        cancelLabel="Keep Active"
        destructive
        icon="warning"
        onConfirm={() => {
          void handleConfirmArchive();
        }}
        onCancel={() => setConfirmArchivePropertyId(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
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
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  bannerText: {
    flex: 1,
  },
  metaCard: {
    gap: Spacing.md,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  metaItem: {
    flexGrow: 1,
    minWidth: 88,
    gap: Spacing.xxs,
  },
  smallPhoneHalfCell: {
    minWidth: '45%',
  },
  divider: {
    height: LayoutConstants.borderWidth,
  },
  archiveCard: {
    gap: Spacing.md,
  },
  archiveHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  archiveTitleBlock: {
    flex: 1,
    minWidth: 180,
    gap: Spacing.xs,
  },
  eligibilityCard: {
    gap: Spacing.md,
  },
  eligibilityHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  eligibilityError: {
    gap: Spacing.xs,
  },
  countsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  countCell: {
    flexGrow: 1,
    minWidth: 88,
    gap: Spacing.xxs,
  },
  blockerBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
});
