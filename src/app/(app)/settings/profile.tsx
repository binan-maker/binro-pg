import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import {
  type OwnerProfileSnapshot,
  type SettingsActionFeedback,
  createOwnerProfileController,
  resolveSingletonSettingsAdapter,
  validateOwnerProfileFullName,
} from '@/features/settings';
import { useTheme } from '@/hooks/use-theme';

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
          label={isRefreshing ? 'Refreshing...' : 'Refresh from Server'}
          variant="outline"
          size="sm"
          disabled={isRefreshing}
          onPress={onRefresh}
        />
      ) : null}
    </View>
  );
}

interface OwnerProfileFormProps {
  initialFullName: string;
  isSaving: boolean;
  onClearFeedback: () => void;
  onSubmit: (fullName: string) => Promise<void>;
}

function OwnerProfileForm({
  initialFullName,
  isSaving,
  onClearFeedback,
  onSubmit,
}: OwnerProfileFormProps) {
  const [fullNameInput, setFullNameInput] = useState(initialFullName);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const submitBusyRef = useRef(false);

  const normalizedInitial = initialFullName.trim().replace(/\s+/g, ' ');
  const normalizedDraft = fullNameInput.trim().replace(/\s+/g, ' ');
  const hasChanges = normalizedDraft !== normalizedInitial;

  const handleSave = async () => {
    if (submitBusyRef.current || isSaving) {
      return;
    }

    const validation = validateOwnerProfileFullName(fullNameInput);
    if (!validation.isValid) {
      setFieldError(validation.error);
      return;
    }

    setFieldError(null);
    submitBusyRef.current = true;
    try {
      await onSubmit(validation.fullName);
    } finally {
      submitBusyRef.current = false;
    }
  };

  return (
    <SurfaceCard style={styles.formCard}>
      <AppInput
        label="Full Name"
        required
        value={fullNameInput}
        placeholder="Enter your full name"
        autoCapitalize="words"
        autoCorrect={false}
        maxLength={120}
        editable={!isSaving}
        errorText={fieldError ?? undefined}
        helperText="Shown across your BinRo PG owner account (2–120 characters)."
        returnKeyType="done"
        onChangeText={(value) => {
          setFullNameInput(value);
          if (fieldError) {
            setFieldError(null);
          }
          onClearFeedback();
        }}
        onSubmitEditing={() => {
          void handleSave();
        }}
      />

      <AppButton
        label={isSaving ? 'Saving Profile...' : 'Save Changes'}
        loading={isSaving}
        disabled={isSaving || !hasChanges}
        fullWidth
        onPress={() => {
          void handleSave();
        }}
      />
    </SurfaceCard>
  );
}

export default function OwnerProfileScreen() {
  const { colors } = useTheme();
  const { user, isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const { status: accessStatus, activeProperty } = useAccess();
  const permissions = usePermissions();
  const { data: onboardingData, refreshStatus: refreshOnboardingStatus } =
    useOnboarding();

  const [controller] = useState(() =>
    createOwnerProfileController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [snapshot, setSnapshot] = useState<OwnerProfileSnapshot>(() =>
    controller.getSnapshot()
  );
  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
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

  const canManageOwnerProfile =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerUserId = canManageOwnerProfile ? (user?.id ?? null) : null;

  useEffect(() => {
    controller.setUser(ownerUserId);
  }, [controller, ownerUserId]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && ownerUserId) {
        wasBlurredRef.current = false;
        void controller.refreshProfile();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [controller, ownerUserId])
  );

  const handlePullRefresh = useCallback(async () => {
    if (!ownerUserId || snapshot.isSaving) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await controller.refreshProfile();
    } finally {
      setIsRefreshingPull(false);
    }
  }, [controller, ownerUserId, snapshot.isSaving]);

  const handleSubmitFullName = useCallback(
    async (fullName: string) => {
      const outcome = await controller.saveFullName(fullName);
      if (outcome.ok) {
        try {
          await refreshOnboardingStatus();
        } catch {
          // Confirmed profile save remains authoritative.
        }
      }
    },
    [controller, refreshOnboardingStatus]
  );

  if (!canManageOwnerProfile) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Owner Profile"
            subtitle="Owner access required"
            showBack
          />
        }>
        <ErrorState
          title="Owner access required"
          message="Only verified property owners can edit their owner profile from this screen."
        />
      </ScreenContainer>
    );
  }

  const displayPhone =
    snapshot.profile?.phoneE164 ??
    user?.phone ??
    onboardingData?.phoneE164 ??
    null;

  const isInitialLoading =
    snapshot.loadStatus === 'loading' && snapshot.profile === null;
  const isInitialError =
    snapshot.loadStatus === 'error' && snapshot.profile === null;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Owner Profile"
          subtitle="Manage your verified account name"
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
          isRefreshing={snapshot.loadStatus === 'loading'}
          onRefresh={() => {
            void controller.refreshProfile();
          }}
        />
      ) : null}

      {isInitialLoading ? (
        <LoadingState title="Loading your profile..." />
      ) : isInitialError ? (
        <ErrorState
          title="Unable to load profile"
          message={
            snapshot.loadError ??
            'Could not load your profile details from the server. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void controller.refreshProfile();
          }}
        />
      ) : snapshot.profile ? (
        <>
          <SectionHeader
            title="Personal Details"
            subtitle="Updates your owner display name after server confirmation"
          />

          <OwnerProfileForm
            key={`${snapshot.profile.id}:${snapshot.profile.updatedAt}`}
            initialFullName={snapshot.profile.fullName ?? ''}
            isSaving={snapshot.isSaving}
            onClearFeedback={() => controller.clearFeedback()}
            onSubmit={handleSubmitFullName}
          />

          <SectionHeader
            title="Verified Identity"
            subtitle="Protected credentials managed by authentication"
          />
          <SurfaceCard subtle style={styles.identityCard}>
            <View style={styles.identityRow}>
              <AppText variant="caption" color="textSecondary">
                Verified Mobile Number
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary">
                {displayPhone
                  ? formatIndianPhoneDisplay(displayPhone)
                  : 'Verified via SMS OTP'}
              </AppText>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.divider }]} />
            <View style={styles.identityNote}>
              <AppIcon name="lock" size="sm" color={colors.textSecondary} />
              <AppText
                variant="caption"
                color="textSecondary"
                style={styles.bannerText}>
                Your SMS OTP mobile number and account credentials cannot be
                modified here. Only your own full name can be edited.
              </AppText>
            </View>
          </SurfaceCard>
        </>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  formCard: {
    gap: Spacing.lg,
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
  identityCard: {
    gap: Spacing.md,
  },
  identityRow: {
    gap: Spacing.xxs,
  },
  divider: {
    height: LayoutConstants.borderWidth,
  },
  identityNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
});
