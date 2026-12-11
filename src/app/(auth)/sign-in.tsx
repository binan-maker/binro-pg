import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { useRouteGuards } from '@/features/access';
import {
  formatIndianPhoneDisplay,
  maskIndianPhoneNumber,
  normalizeIndianPhoneNumber,
  useAuth,
  useOtpCooldown,
  validateOtpCode,
} from '@/features/auth';
import { useWardenInvite } from '@/features/invitations';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

type SignInStep = 'phone' | 'otp';

export default function SignInScreen() {
  const { colors } = useTheme();
  const {
    user,
    isLoading,
    isAuthenticated,
    authError,
    resendCooldownEndsAtMs,
    sendPhoneOtp,
    verifyPhoneOtp,
    resendPhoneOtp,
    signOut,
    clearAuthError,
  } = useAuth();
  const {
    status: onboardingStatus,
    data: onboardingData,
    errorMessage: onboardingErrorMessage,
    refreshStatus: refreshOnboardingStatus,
  } = useOnboarding();
  const { hasPendingToken } = useWardenInvite();
  const {
    status: incomingTransferStatus,
    hasPendingTransfer: hasPendingIncomingTransfer,
  } = useOwnership();
  const guards = useRouteGuards();

  const remainingCooldownSeconds = useOtpCooldown(resendCooldownEndsAtMs);

  const [step, setStep] = useState<SignInStep>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [sentPhoneE164, setSentPhoneE164] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const actionBusyRef = useRef(false);

  const handleSendOtp = async () => {
    if (actionBusyRef.current) {
      return;
    }

    const validation = normalizeIndianPhoneNumber(phoneInput);
    if (!validation.isValid) {
      setPhoneError(validation.error);
      return;
    }

    actionBusyRef.current = true;
    setIsSendingOtp(true);
    setPhoneError(null);
    setOtpError(null);
    clearAuthError();

    try {
      const result = await sendPhoneOtp(validation.e164);
      if (result.ok) {
        setSentPhoneE164(result.normalizedPhone ?? validation.e164);
        setOtpInput('');
        setStep('otp');
      } else {
        setPhoneError(result.error ?? 'Unable to send OTP right now.');
      }
    } finally {
      actionBusyRef.current = false;
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (actionBusyRef.current) {
      return;
    }

    const targetPhone = sentPhoneE164 ?? phoneInput;
    const otpValidation = validateOtpCode(otpInput);
    if (!otpValidation.isValid) {
      setOtpError(otpValidation.error);
      return;
    }

    actionBusyRef.current = true;
    setIsVerifyingOtp(true);
    setOtpError(null);
    clearAuthError();

    try {
      const result = await verifyPhoneOtp(targetPhone, otpValidation.token);
      if (!result.ok) {
        setOtpError(result.error ?? 'Unable to verify OTP right now.');
      } else {
        setOtpInput('');
      }
    } finally {
      actionBusyRef.current = false;
      setIsVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (actionBusyRef.current || remainingCooldownSeconds > 0) {
      return;
    }

    const targetPhone = sentPhoneE164 ?? phoneInput;
    actionBusyRef.current = true;
    setIsResendingOtp(true);
    setOtpError(null);
    clearAuthError();

    try {
      const result = await resendPhoneOtp(targetPhone);
      if (!result.ok && result.error) {
        setOtpError(result.error);
      }
    } finally {
      actionBusyRef.current = false;
      setIsResendingOtp(false);
    }
  };

  const handleChangePhone = () => {
    if (actionBusyRef.current) {
      return;
    }
    setOtpInput('');
    setOtpError(null);
    clearAuthError();
    setStep('phone');
  };

  const handleSignOut = async () => {
    if (actionBusyRef.current) {
      return;
    }

    actionBusyRef.current = true;
    setIsSigningOut(true);
    clearAuthError();

    try {
      const result = await signOut();
      if (result.ok) {
        setOtpInput('');
        setOtpError(null);
        setPhoneError(null);
        setSentPhoneE164(null);
        setStep('phone');
      }
    } finally {
      actionBusyRef.current = false;
      setIsSigningOut(false);
    }
  };

  if (isLoading) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Sign In"
            subtitle="Checking authentication state"
            showBack
          />
        }>
        <LoadingState
          title="Checking session..."
          description="Restoring your secure BinRo PG session."
        />
      </ScreenContainer>
    );
  }

  if (isAuthenticated && user) {
    if (hasPendingToken) {
      return (
        <ScreenContainer
          header={
            <ScreenHeader
              title="Account Verified"
              subtitle="Returning to invitation"
              showBack
            />
          }>
          <LoadingState
            title="Returning to invitation..."
            description="Verifying your BinRo PG warden invitation."
          />
        </ScreenContainer>
      );
    }

    if (
      onboardingStatus === 'loading' ||
      onboardingStatus === 'unauthenticated' ||
      incomingTransferStatus === 'loading' ||
      incomingTransferStatus === 'unauthenticated'
    ) {
      return (
        <ScreenContainer
          header={
            <ScreenHeader
              title="Account Verified"
              subtitle="Checking account access"
              showBack
            />
          }>
          <LoadingState
            title="Checking account setup..."
            description="Checking pending business ownership transfers and your PG property setup."
          />
        </ScreenContainer>
      );
    }

    if (
      onboardingStatus === 'network_error' ||
      onboardingStatus === 'config_error'
    ) {
      return (
        <ScreenContainer
          header={
            <ScreenHeader
              title="Account Verified"
              subtitle="Unable to verify onboarding"
              showBack
            />
          }>
          <ErrorState
            title={
              onboardingStatus === 'network_error'
                ? 'Connection issue'
                : 'Service configuration error'
            }
            message={
              onboardingErrorMessage ??
              'Unable to verify your onboarding status right now. Please try again.'
            }
            retryLabel="Retry Check"
            onRetry={() => {
              void refreshOnboardingStatus();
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

    const isSetupComplete = onboardingStatus === 'completed';

    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Account Verified"
            subtitle="Signed in with mobile OTP"
            showBack
          />
        }>
        <SurfaceCard style={styles.card}>
          <View style={styles.verifiedHeader}>
            <StatusBadge
              label={isSetupComplete ? 'Owner Onboarded' : 'Onboarding Needed'}
              tone={isSetupComplete ? 'success' : 'info'}
            />
            <AppText variant="heading" color="textPrimary">
              {isSetupComplete
                ? 'Signed in to BinRo PG'
                : 'Complete your owner setup'}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {isSetupComplete
                ? 'Your mobile number is verified and your first PG property is ready.'
                : 'Your mobile number is verified. Add your full name and first PG property details to get started.'}
            </AppText>
          </View>

          <SurfaceCard subtle style={styles.phoneSummary}>
            <AppText variant="caption" color="textSecondary">
              Verified Mobile Number
            </AppText>
            <AppText variant="subheading" color="textPrimary">
              {formatIndianPhoneDisplay(onboardingData?.phoneE164 ?? user.phone)}
            </AppText>
            {isSetupComplete && onboardingData?.fullName ? (
              <AppText variant="caption" color="textSecondary">
                {onboardingData.fullName}
                {onboardingData.firstPropertyName
                  ? ` · ${onboardingData.firstPropertyName}`
                  : ''}
              </AppText>
            ) : null}
          </SurfaceCard>

          {authError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                },
              ]}>
              <AppIcon name="error" size="sm" color={colors.error} />
              <AppText variant="caption" color="error" style={styles.bannerText}>
                {authError}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actionStack}>
            {isSetupComplete ? (
              <AppButton
                label="Continue"
                disabled={isSigningOut}
                fullWidth
                onPress={() => router.replace(guards.defaultAuthenticatedDestination)}
              />
            ) : hasPendingIncomingTransfer ? (
              <AppButton
                label="Review Incoming Ownership Transfer"
                disabled={isSigningOut}
                fullWidth
                onPress={() =>
                  router.replace(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)
                }
              />
            ) : (
              <AppButton
                label="Continue Owner Setup"
                disabled={isSigningOut}
                fullWidth
                onPress={() => router.replace(APP_ROUTES.OWNER_ONBOARDING)}
              />
            )}
            <AppButton
              label="Sign Out"
              variant="outline"
              loading={isSigningOut}
              disabled={isSigningOut}
              fullWidth
              onPress={handleSignOut}
            />
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  const displayTargetPhone = maskIndianPhoneNumber(sentPhoneE164 ?? phoneInput);
  const bannerError =
    step === 'phone'
      ? !phoneError
        ? authError
        : null
      : !otpError
        ? authError
        : null;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title={step === 'phone' ? 'Sign In' : 'Verify Code'}
          subtitle={step === 'phone' ? 'Owner & warden access' : 'SMS verification'}
          showBack
          onBackPress={step === 'otp' ? handleChangePhone : undefined}
        />
      }>
      {hasPendingToken ? (
        <SurfaceCard
          subtle
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.infoSurface,
            borderColor: colors.infoBorder,
          }}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <AppText variant="caption" color="info" style={styles.bannerText}>
            Verify the invited Indian mobile number (+91) to accept your warden invitation.
          </AppText>
        </SurfaceCard>
      ) : null}

      {bannerError ? (
        <View
          style={[
            styles.errorBanner,
            {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
            },
          ]}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <AppText variant="caption" color="error" style={styles.bannerText}>
            {bannerError}
          </AppText>
        </View>
      ) : null}

      {step === 'phone' ? (
        <SurfaceCard style={styles.card}>
          <View style={styles.headerText}>
            <AppText variant="heading" color="textPrimary">
              Sign in with mobile number
            </AppText>
            <AppText variant="body" color="textSecondary">
              Enter your Indian mobile number. We will send a 6-digit verification code by SMS for owners and wardens.
            </AppText>
          </View>

          <AppInput
            label="Mobile Number"
            required
            prefixText="+91"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            returnKeyType="send"
            editable={!isSendingOtp}
            value={phoneInput}
            onChangeText={(text) => {
              setPhoneInput(text);
              if (phoneError) setPhoneError(null);
              if (authError) clearAuthError();
            }}
            onSubmitEditing={handleSendOtp}
            placeholder="98765 43210"
            errorText={phoneError ?? undefined}
            helperText="Enter your 10-digit Indian mobile number."
          />

          <AppButton
            label="Continue"
            loading={isSendingOtp}
            disabled={isSendingOtp}
            fullWidth
            onPress={handleSendOtp}
          />
        </SurfaceCard>
      ) : (
        <SurfaceCard style={styles.card}>
          <View style={styles.headerText}>
            <AppText variant="heading" color="textPrimary">
              Enter verification code
            </AppText>
            <AppText variant="body" color="textSecondary">
              Enter the 6-digit SMS code sent to{' '}
              <AppText variant="bodyMedium" color="textPrimary">
                {displayTargetPhone}
              </AppText>
              .
            </AppText>
          </View>

          <AppInput
            label="6-Digit OTP"
            required
            keyboardType="number-pad"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            maxLength={6}
            returnKeyType="done"
            editable={!isVerifyingOtp && !isResendingOtp}
            value={otpInput}
            onChangeText={(text) => {
              setOtpInput(text.replace(/\s+/g, ''));
              if (otpError) setOtpError(null);
              if (authError) clearAuthError();
            }}
            onSubmitEditing={handleVerifyOtp}
            placeholder="123456"
            errorText={otpError ?? undefined}
            helperText="Check your SMS messages for the 6-digit verification code."
          />

          <AppButton
            label="Verify & Continue"
            loading={isVerifyingOtp}
            disabled={isVerifyingOtp || isResendingOtp}
            fullWidth
            onPress={handleVerifyOtp}
          />

          <View style={[styles.otpFooter, { borderTopColor: colors.divider }]}>
            <View style={styles.resendRow}>
              <AppText variant="caption" color="textSecondary">
                {remainingCooldownSeconds > 0
                  ? `Resend available in ${remainingCooldownSeconds}s`
                  : "Didn't receive the SMS code?"}
              </AppText>
              <AppButton
                label="Resend OTP"
                variant="ghost"
                size="sm"
                loading={isResendingOtp}
                disabled={
                  remainingCooldownSeconds > 0 ||
                  isVerifyingOtp ||
                  isResendingOtp
                }
                onPress={handleResendOtp}
              />
            </View>

            <AppButton
              label="Change Phone Number"
              variant="outline"
              size="sm"
              disabled={isVerifyingOtp || isResendingOtp}
              fullWidth
              onPress={handleChangePhone}
            />
          </View>
        </SurfaceCard>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.lg,
  },
  headerText: {
    gap: Spacing.xs,
  },
  verifiedHeader: {
    gap: Spacing.sm,
  },
  phoneSummary: {
    gap: Spacing.xxs,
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
  actionStack: {
    gap: Spacing.sm,
  },
  otpFooter: {
    paddingTop: Spacing.md,
    borderTopWidth: LayoutConstants.borderWidth,
    gap: Spacing.sm,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
});
