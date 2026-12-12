import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ErrorState,
  LoadingState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess } from '@/features/access';
import { formatIndianPhoneDisplay, useAuth } from '@/features/auth';
import {
  type OwnerOnboardingFormErrors,
  type OwnerOnboardingFormInput,
  useOnboarding,
  validateOwnerOnboardingForm,
} from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

type OnboardingStep = 'form' | 'review';

const EMPTY_FORM: OwnerOnboardingFormInput = {
  fullName: '',
  propertyName: '',
  addressLine: '',
  locality: '',
  city: '',
  state: '',
  postalCode: '',
};

interface SummaryRowProps {
  label: string;
  value: string;
}

function SummaryRow({ label, value }: SummaryRowProps) {
  return (
    <View style={styles.summaryRow}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <AppText variant="bodyMedium" color="textPrimary">
        {value}
      </AppText>
    </View>
  );
}

export default function OwnerOnboardingScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const {
    user,
    isLoading: isAuthLoading,
    isAuthenticated,
    pendingSignupFullName,
    clearPendingSignupFullName,
    signOut,
  } = useAuth();
  const {
    status,
    data,
    errorMessage,
    isSubmitting,
    completionResult,
    refreshStatus,
    submitOnboarding,
    clearError,
  } = useOnboarding();
  const {
    status: accessStatus,
    isRefreshing: isAccessRefreshing,
    errorMessage: accessErrorMessage,
    refreshAccess,
  } = useAccess();
  const {
    status: incomingTransferStatus,
    transfers: incomingTransfers,
    hasPendingTransfer: hasPendingIncomingTransfer,
    isRefreshing: isRefreshingIncomingTransfers,
    refreshPendingTransfers,
  } = useOwnership();

  const [step, setStep] = useState<OnboardingStep>('form');
  const [form, setForm] = useState<OwnerOnboardingFormInput>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<OwnerOnboardingFormErrors>({});
  const [submitBannerError, setSubmitBannerError] = useState<string | null>(
    null
  );
  const [postSubmitAccessNotice, setPostSubmitAccessNotice] = useState<
    string | null
  >(null);
  const [isConfirmingAccess, setIsConfirmingAccess] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const actionBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const lastUserIdRef = useRef<string | null>(null);
  const prefilledForUserRef = useRef<string | null>(null);

  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const fullNameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const propertyNameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const addressLineRef = useRef<ComponentRef<typeof TextInput>>(null);
  const localityRef = useRef<ComponentRef<typeof TextInput>>(null);
  const cityRef = useRef<ComponentRef<typeof TextInput>>(null);
  const stateRef = useRef<ComponentRef<typeof TextInput>>(null);
  const postalCodeRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (lastUserIdRef.current !== currentUserId) {
      lastUserIdRef.current = currentUserId;
      prefilledForUserRef.current = null;
      setStep('form');
      setForm(EMPTY_FORM);
      setFieldErrors({});
      setSubmitBannerError(null);
      setPostSubmitAccessNotice(null);
      setIsConfirmingAccess(false);
    }
  }, [user?.id]);

  useEffect(() => {
    const resolvedFullName = data?.fullName ?? pendingSignupFullName;
    if (!user?.id || !resolvedFullName) {
      return;
    }
    if (prefilledForUserRef.current === user.id) {
      return;
    }
    prefilledForUserRef.current = user.id;
    const savedFullName = resolvedFullName;
    setForm((prev) =>
      prev.fullName.trim().length > 0 ? prev : { ...prev, fullName: savedFullName }
    );
  }, [user?.id, data?.fullName, pendingSignupFullName]);

  useEffect(() => {
    if (status === 'completed') {
      clearPendingSignupFullName();
    }
  }, [status, clearPendingSignupFullName]);

  useEffect(() => {
    if (
      status === 'completed' &&
      accessStatus === 'owner' &&
      !isSubmitting &&
      !isConfirmingAccess
    ) {
      router.replace(APP_ROUTES.HOME);
    }
  }, [status, accessStatus, isSubmitting, isConfirmingAccess]);

  const updateField = (
    key: keyof OwnerOnboardingFormInput,
    value: string
  ) => {
    setForm((prev) => ({
      ...prev,
      [key]: value,
    }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({
        ...prev,
        [key]: undefined,
      }));
    }
    if (submitBannerError) {
      setSubmitBannerError(null);
    }
    if (errorMessage) {
      clearError();
    }
  };

  const confirmOwnerAccessWithRetry = async (
    preferredPropertyId: string | null
  ) => {
    let refreshRes = await refreshAccess({
      forceFresh: true,
      preferredPropertyId,
    });

    if ((!refreshRes.ok || refreshRes.status !== 'owner') && mountedRef.current) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (!mountedRef.current) {
        return refreshRes;
      }
      refreshRes = await refreshAccess({
        forceFresh: true,
        preferredPropertyId,
      });
    }

    return refreshRes;
  };

  const handleReviewPress = () => {
    if (
      actionBusyRef.current ||
      isSubmitting ||
      isSigningOut ||
      isConfirmingAccess
    ) {
      return;
    }

    const validation = validateOwnerOnboardingForm(form);
    if (!validation.isValid) {
      setFieldErrors(validation.errors);
      setSubmitBannerError(validation.summaryError);
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    setForm({
      fullName: validation.payload.fullName,
      propertyName: validation.payload.propertyName,
      addressLine: validation.payload.addressLine,
      locality: validation.payload.locality ?? '',
      city: validation.payload.city,
      state: validation.payload.state,
      postalCode: validation.payload.postalCode,
    });
    setFieldErrors({});
    setSubmitBannerError(null);
    clearError();
    setStep('review');
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleSubmitOnboarding = async () => {
    if (
      actionBusyRef.current ||
      isSubmitting ||
      isSigningOut ||
      isConfirmingAccess
    ) {
      return;
    }

    actionBusyRef.current = true;
    setSubmitBannerError(null);
    setPostSubmitAccessNotice(null);

    try {
      const outcome = await submitOnboarding(form);
      if (!outcome.ok) {
        if (outcome.errorCategory === 'already_completed') {
          setIsConfirmingAccess(true);
          const refreshRes = await confirmOwnerAccessWithRetry(
            data?.firstPropertyId ?? null
          );
          if (refreshRes.ok && refreshRes.status === 'owner') {
            router.replace(APP_ROUTES.HOME);
            return;
          }
          if (!refreshRes.ok) {
            setPostSubmitAccessNotice(refreshRes.error);
          } else {
            setPostSubmitAccessNotice(
              'Owner onboarding is already complete, and active property access could not be confirmed yet. Tap Verify Access & Continue to retry.'
            );
          }
          return;
        }
        if (outcome.fieldErrors) {
          setFieldErrors(outcome.fieldErrors);
          setStep('form');
        }
        setSubmitBannerError(outcome.error);
      } else {
        setIsConfirmingAccess(true);
        const refreshRes = await confirmOwnerAccessWithRetry(
          outcome.result?.propertyId ?? null
        );
        if (refreshRes.ok && refreshRes.status === 'owner') {
          router.replace(APP_ROUTES.HOME);
          return;
        }
        if (!refreshRes.ok) {
          setPostSubmitAccessNotice(refreshRes.error);
        } else {
          setPostSubmitAccessNotice(
            'Your PG property was created, and active owner access is still syncing. Tap Verify Access & Continue to enter your workspace.'
          );
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsConfirmingAccess(false);
      }
      actionBusyRef.current = false;
    }
  };

  const handleVerifyCompletedAccess = async () => {
    if (
      actionBusyRef.current ||
      isConfirmingAccess ||
      isAccessRefreshing ||
      isSigningOut
    ) {
      return;
    }

    if (accessStatus === 'owner') {
      router.replace(APP_ROUTES.HOME);
      return;
    }

    actionBusyRef.current = true;
    setIsConfirmingAccess(true);
    setPostSubmitAccessNotice(null);

    try {
      const res = await confirmOwnerAccessWithRetry(
        completionResult?.propertyId ?? data?.firstPropertyId ?? null
      );
      if (res.ok && res.status === 'owner') {
        router.replace(APP_ROUTES.HOME);
      } else if (!res.ok) {
        setPostSubmitAccessNotice(res.error);
      } else {
        setPostSubmitAccessNotice(
          'Active owner access could not be confirmed yet. Please try again.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsConfirmingAccess(false);
      }
      actionBusyRef.current = false;
    }
  };

  const handleSignOut = async () => {
    if (actionBusyRef.current || isSubmitting || isSigningOut) {
      return;
    }

    actionBusyRef.current = true;
    setIsSigningOut(true);
    try {
      const result = await signOut();
      if (result.ok) {
        router.replace(APP_ROUTES.SIGN_IN);
      }
    } finally {
      if (mountedRef.current) {
        setIsSigningOut(false);
      }
      actionBusyRef.current = false;
    }
  };

  if (isAuthLoading || status === 'loading') {
    return (
      <ScreenContainer centered maxWidth={layout.authMaxWidth}>
        <LoadingState
          title="Checking owner setup..."
          description="Verifying your profile and first PG property status."
        />
      </ScreenContainer>
    );
  }

  if (!isAuthenticated || !user || status === 'unauthenticated') {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Owner Setup"
            subtitle="Mobile sign-in required"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Sign In Required" tone="warning" />
            <AppText variant="heading" color="textPrimary">
              Sign in before creating a property
            </AppText>
            <AppText variant="body" color="textSecondary">
              Verify your Indian mobile number with OTP first, then complete your owner profile and first PG property setup.
            </AppText>
          </View>

          <AppButton
            label="Go to Sign In"
            fullWidth
            onPress={() => router.replace(APP_ROUTES.SIGN_IN)}
          />
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  if (status === 'network_error' || status === 'config_error') {
    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Owner Setup"
            subtitle="Unable to verify setup"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <ErrorState
          title={
            status === 'network_error'
              ? 'Connection issue'
              : 'Service configuration error'
          }
          message={
            errorMessage ??
            'Unable to verify your onboarding status right now. Please try again.'
          }
          retryLabel="Retry Status Check"
          onRetry={() => {
            void refreshStatus();
          }}
        />

        <AppButton
          label="Sign Out"
          variant="outline"
          loading={isSigningOut}
          disabled={isSigningOut}
          fullWidth
          onPress={handleSignOut}
        />
      </ScreenContainer>
    );
  }

  if (status === 'completed') {
    const resolvedOwnerName =
      completionResult?.fullName ?? data?.fullName ?? 'PG Owner';
    const resolvedPropertyName =
      completionResult?.propertyName ?? data?.firstPropertyName ?? 'Your PG Property';
    const hasLocationDetails = Boolean(
      completionResult?.city &&
        completionResult?.state &&
        completionResult?.postalCode
    );
    const isVerifyingOwnerAccess = isConfirmingAccess || isAccessRefreshing;
    const activeAccessError =
      accessStatus === 'error'
        ? accessErrorMessage ?? postSubmitAccessNotice
        : postSubmitAccessNotice;

    return (
      <ScreenContainer
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="Setup Complete"
            subtitle="Owner account ready"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Owner Onboarded" tone="success" />
            <AppText variant="heading" color="textPrimary">
              {completionResult
                ? 'Your PG property is ready'
                : 'Owner onboarding already completed'}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {isVerifyingOwnerAccess
                ? 'Confirming your active owner access with BinRo PG...'
                : completionResult
                  ? 'Your owner profile and first PG property have been created with India (INR) defaults.'
                  : 'Your owner account and first PG property are already set up on BinRo PG.'}
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.summaryCard}>
            <SummaryRow label="Owner Name" value={resolvedOwnerName} />
            <SummaryRow label="Primary PG / Property" value={resolvedPropertyName} />
            {hasLocationDetails && completionResult ? (
              <SummaryRow
                label="Location"
                value={`${completionResult.city}, ${completionResult.state} - ${completionResult.postalCode}`}
              />
            ) : null}
            <SummaryRow
              label="Region & Currency"
              value="India (IN) · INR (₹) · Asia/Kolkata"
            />
          </SurfaceCard>

          {!isVerifyingOwnerAccess && activeAccessError ? (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.errorBanner,
                {
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                },
              ]}>
              <AppIcon name="error" size="sm" color={colors.error} />
              <AppText variant="caption" color="error" style={styles.bannerText}>
                {activeAccessError}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actionStack}>
            <AppButton
              label={
                isVerifyingOwnerAccess
                  ? 'Confirming Access...'
                  : accessStatus === 'owner'
                    ? 'Continue to BinRo PG'
                    : 'Verify Access & Continue'
              }
              loading={isVerifyingOwnerAccess}
              disabled={isVerifyingOwnerAccess || isSigningOut}
              fullWidth
              onPress={() => {
                void handleVerifyCompletedAccess();
              }}
            />
            <AppButton
              label="Sign Out"
              variant="outline"
              loading={isSigningOut}
              disabled={isSigningOut || isVerifyingOwnerAccess}
              fullWidth
              onPress={handleSignOut}
            />
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  const verifiedPhoneDisplay = formatIndianPhoneDisplay(
    data?.phoneE164 ?? user.phone
  );
  const activeBannerError = submitBannerError ?? errorMessage;
  const validationPreview = validateOwnerOnboardingForm(form);
  const reviewPayload = validationPreview.isValid
    ? validationPreview.payload
    : null;

  return (
    <ScreenContainer
      scrollViewRef={scrollViewRef}
      maxWidth={layout.authMaxWidth}
      header={
        <ScreenHeader
          title="Owner Setup"
          subtitle={
            step === 'form'
              ? 'Step 1 of 2 · Owner & property details'
              : 'Step 2 of 2 · Review & create'
          }
          showBrandMark={step === 'form'}
          showBack={step === 'review'}
          maxWidth={layout.authMaxWidth}
          onBackPress={
            step === 'review' && !isSubmitting
              ? () => {
                  setSubmitBannerError(null);
                  clearError();
                  setStep('form');
                }
              : undefined
          }
          rightAction={
            step === 'form' ? (
              <AppButton
                label="Sign Out"
                variant="ghost"
                size="sm"
                loading={isSigningOut}
                disabled={isSubmitting || isSigningOut}
                onPress={handleSignOut}
              />
            ) : undefined
          }
        />
      }
      footer={
        step === 'form' ? (
          <View style={styles.footerStack}>
            <AppButton
              label="Review Details"
              disabled={isSubmitting || isSigningOut}
              fullWidth
              onPress={handleReviewPress}
            />
          </View>
        ) : (
          <View style={styles.footerStack}>
            <AppButton
              label={
                isSubmitting
                  ? 'Creating Property...'
                  : 'Create Owner Account & Property'
              }
              loading={isSubmitting}
              disabled={isSubmitting || isSigningOut}
              fullWidth
              onPress={handleSubmitOnboarding}
            />
            <AppButton
              label="Edit Details"
              variant="outline"
              disabled={isSubmitting || isSigningOut}
              fullWidth
              onPress={() => {
                setSubmitBannerError(null);
                clearError();
                setStep('form');
              }}
            />
          </View>
        )
      }>
      {hasPendingIncomingTransfer && step === 'form' ? (
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge
              label={`${incomingTransfers.length} Pending Transfer`}
              tone="info"
            />
            <AppText variant="subheading" color="textPrimary">
              Existing PG business transfer waiting for you
            </AppText>
            <AppText variant="body" color="textSecondary">
              You do not need to create a new PG property if you are taking over an existing business sent to your mobile number.
            </AppText>
          </View>
          <AppButton
            label="Review & Accept Business Transfer"
            leadingIcon="building"
            disabled={isSubmitting || isSigningOut}
            fullWidth
            onPress={() => router.replace(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)}
          />
        </SurfaceCard>
      ) : null}

      {incomingTransferStatus === 'error' && step === 'form' ? (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.warningSurface,
              borderColor: colors.warningBorder,
            },
          ]}>
          <AppIcon name="warning" size="sm" color={colors.warning} />
          <View style={styles.bannerText}>
            <AppText variant="caption" color="textPrimary">
              Could not check if an existing PG business transfer was sent to your mobile number.
            </AppText>
            <AppButton
              label={
                isRefreshingIncomingTransfers
                  ? 'Checking...'
                  : 'Retry Transfer Check'
              }
              variant="ghost"
              size="sm"
              disabled={isRefreshingIncomingTransfers || isSubmitting}
              onPress={() => {
                void refreshPendingTransfers();
              }}
            />
          </View>
        </View>
      ) : null}

      {activeBannerError ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
            },
          ]}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <AppText variant="caption" color="error" style={styles.bannerText}>
            {activeBannerError}
          </AppText>
        </View>
      ) : null}

      {step === 'form' ? (
        <>
          <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
            <View style={styles.headerBlock}>
              <StatusBadge label="Step 1 of 2" tone="info" />
              <AppText variant="heading" color="textPrimary">
                Set up your owner profile
              </AppText>
              <AppText variant="body" color="textSecondary">
                Add your name and first PG or hostel details to open your workspace.
              </AppText>
            </View>

            <SurfaceCard subtle style={styles.summaryCard}>
              <SummaryRow
                label="Verified Mobile Number"
                value={verifiedPhoneDisplay}
              />
            </SurfaceCard>

            <AppInput
              ref={fullNameRef}
              label="Owner Full Name"
              required
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.fullName}
              onChangeText={(text) => updateField('fullName', text)}
              onSubmitEditing={() => propertyNameRef.current?.focus()}
              placeholder="Ramesh Kumar"
              errorText={fieldErrors.fullName}
            />
          </SurfaceCard>

          <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
            <View style={styles.headerBlock}>
              <AppText variant="subheading" color="textPrimary">
                First PG / Hostel Property
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Saved with India (IN), INR (₹), and Asia/Kolkata timezone defaults.
              </AppText>
            </View>

            <AppInput
              ref={propertyNameRef}
              label="PG / Property Name"
              required
              autoCapitalize="words"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.propertyName}
              onChangeText={(text) => updateField('propertyName', text)}
              onSubmitEditing={() => addressLineRef.current?.focus()}
              placeholder="Sri Sai Residency PG"
              errorText={fieldErrors.propertyName}
            />

            <AppInput
              ref={addressLineRef}
              label="Street / Building Address"
              required
              autoCapitalize="sentences"
              autoComplete="street-address"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.addressLine}
              onChangeText={(text) => updateField('addressLine', text)}
              onSubmitEditing={() => localityRef.current?.focus()}
              placeholder="42, 7th Cross, 16th Main Road"
              errorText={fieldErrors.addressLine}
            />

            <AppInput
              ref={localityRef}
              label="Area / Locality"
              autoCapitalize="words"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.locality}
              onChangeText={(text) => updateField('locality', text)}
              onSubmitEditing={() => cityRef.current?.focus()}
              placeholder="BTM Layout 2nd Stage"
              helperText="Optional neighborhood or landmark."
              errorText={fieldErrors.locality}
            />

            <AppInput
              ref={cityRef}
              label="City"
              required
              autoCapitalize="words"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.city}
              onChangeText={(text) => updateField('city', text)}
              onSubmitEditing={() => stateRef.current?.focus()}
              placeholder="Bengaluru"
              errorText={fieldErrors.city}
            />

            <AppInput
              ref={stateRef}
              label="State"
              required
              autoCapitalize="words"
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!isSubmitting && !isSigningOut}
              value={form.state}
              onChangeText={(text) => updateField('state', text)}
              onSubmitEditing={() => postalCodeRef.current?.focus()}
              placeholder="Karnataka"
              errorText={fieldErrors.state}
            />

            <AppInput
              ref={postalCodeRef}
              label="PIN Code"
              required
              keyboardType="number-pad"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              returnKeyType="done"
              editable={!isSubmitting && !isSigningOut}
              value={form.postalCode}
              onChangeText={(text) =>
                updateField('postalCode', text.replace(/[^0-9]/g, '').slice(0, 6))
              }
              onSubmitEditing={handleReviewPress}
              placeholder="560029"
              helperText="6-digit Indian postal PIN code."
              errorText={fieldErrors.postalCode}
            />
          </SurfaceCard>
        </>
      ) : (
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.headerBlock}>
            <StatusBadge label="Step 2 of 2" tone="info" />
            <AppText variant="heading" color="textPrimary">
              Review & create property
            </AppText>
            <AppText variant="body" color="textSecondary">
              Confirm your owner and PG property details before creating your workspace.
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.summaryCard}>
            <SummaryRow
              label="Owner Full Name"
              value={reviewPayload?.fullName ?? form.fullName}
            />
            <SummaryRow
              label="Verified Mobile Number"
              value={verifiedPhoneDisplay}
            />
            <SummaryRow
              label="PG / Property Name"
              value={reviewPayload?.propertyName ?? form.propertyName}
            />
            <SummaryRow
              label="Address"
              value={reviewPayload?.addressLine ?? form.addressLine}
            />
            {(reviewPayload?.locality ?? form.locality.trim()) ? (
              <SummaryRow
                label="Area / Locality"
                value={reviewPayload?.locality ?? form.locality.trim()}
              />
            ) : null}
            <SummaryRow
              label="City"
              value={reviewPayload?.city ?? form.city}
            />
            <SummaryRow
              label="State"
              value={reviewPayload?.state ?? form.state}
            />
            <SummaryRow
              label="PIN Code"
              value={reviewPayload?.postalCode ?? form.postalCode}
            />
            <SummaryRow
              label="Defaults"
              value="India (IN) · INR (₹) · Asia/Kolkata"
            />
          </SurfaceCard>
        </SurfaceCard>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  headerBlock: {
    gap: Spacing.xs,
  },
  summaryCard: {
    gap: Spacing.sm,
  },
  summaryRow: {
    gap: Spacing.xxs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
  footerStack: {
    gap: Spacing.sm,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  bannerText: {
    flex: 1,
  },
});
