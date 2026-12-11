import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { IndianPhoneField, OtpCodeInput } from '@/components/auth';
import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ErrorState,
  LoadingState,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useRouteGuards } from '@/features/access';
import {
  formatIndianPhoneDisplay,
  maskIndianPhoneNumber,
  normalizeIndianPhoneNumber,
  OTP_CODE_LENGTH,
  useAuth,
  useOtpCooldown,
  validateOtpCode,
} from '@/features/auth';
import { useWardenInvite } from '@/features/invitations';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

type SignInStep = 'phone' | 'otp';
type AuthEntryMode = 'sign_in' | 'sign_up';

export default function SignInScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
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

  const [entryMode, setEntryMode] = useState<AuthEntryMode>('sign_in');
  const [step, setStep] = useState<SignInStep>('phone');
  const [phoneDigits, setPhoneDigits] = useState('');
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
    if (actionBusyRef.current || isSendingOtp) {
      return;
    }

    const validation = normalizeIndianPhoneNumber(phoneDigits);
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
    if (actionBusyRef.current || isVerifyingOtp || isResendingOtp) {
      return;
    }

    const targetPhone = sentPhoneE164 ?? phoneDigits;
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
    if (
      actionBusyRef.current ||
      remainingCooldownSeconds > 0 ||
      isVerifyingOtp ||
      isResendingOtp
    ) {
      return;
    }

    const targetPhone = sentPhoneE164 ?? phoneDigits;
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
    if (actionBusyRef.current || isVerifyingOtp || isResendingOtp) {
      return;
    }
    setOtpInput('');
    setOtpError(null);
    clearAuthError();
    setStep('phone');
  };

  const handleSignOut = async () => {
    if (actionBusyRef.current || isSigningOut) {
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
      <ScreenContainer centered maxWidth={layout.authMaxWidth}>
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
        <ScreenContainer centered maxWidth={layout.authMaxWidth}>
          <LoadingState
            title="Returning to invitation..."
            description="Verifying your BinRo PG warden invitation."
          />
        </ScreenContainer>
      );
    }

    if (
      guards.isResolving ||
      onboardingStatus === 'loading' ||
      onboardingStatus === 'unauthenticated' ||
      incomingTransferStatus === 'loading' ||
      incomingTransferStatus === 'unauthenticated'
    ) {
      return (
        <ScreenContainer centered maxWidth={layout.authMaxWidth}>
          <LoadingState
            title="Opening your workspace..."
            description="Checking your BinRo PG account setup and property access."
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
          centered
          maxWidth={layout.authMaxWidth}
          header={
            <ScreenHeader
              title="BinRo PG"
              subtitle="Unable to verify setup"
              showBrandMark
              maxWidth={layout.authMaxWidth}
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
        centered
        maxWidth={layout.authMaxWidth}
        header={
          <ScreenHeader
            title="BinRo PG"
            subtitle="Signed in with mobile OTP"
            showBrandMark
            maxWidth={layout.authMaxWidth}
          />
        }>
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.verifiedHeader}>
            <StatusBadge
              label={isSetupComplete ? 'Account Ready' : 'Onboarding Needed'}
              tone={isSetupComplete ? 'success' : 'info'}
            />
            <AppText variant="heading" color="textPrimary">
              {isSetupComplete
                ? 'Signed in to BinRo PG'
                : 'Complete your owner setup'}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {isSetupComplete
                ? 'Your mobile number is verified and ready.'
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
          </SurfaceCard>

          <View style={styles.actionStack}>
            {isSetupComplete ? (
              <AppButton
                label="Continue"
                disabled={isSigningOut}
                fullWidth
                onPress={() =>
                  router.replace(guards.defaultAuthenticatedDestination)
                }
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

  const displayTargetPhone = maskIndianPhoneNumber(sentPhoneE164 ?? phoneDigits);
  const bannerError =
    step === 'phone'
      ? !phoneError
        ? authError
        : null
      : !otpError
        ? authError
        : null;

  const isPhoneComplete = phoneDigits.length === 10;
  const isOtpComplete = otpInput.length === OTP_CODE_LENGTH;
  const isSignUpMode = !hasPendingToken && entryMode === 'sign_up';

  const handleModeSelect = (nextMode: AuthEntryMode) => {
    if (isSendingOtp || entryMode === nextMode) {
      return;
    }
    setEntryMode(nextMode);
    if (phoneError) setPhoneError(null);
    if (authError) clearAuthError();
  };

  return (
    <ScreenContainer
      centered={step === 'phone'}
      maxWidth={layout.authMaxWidth}
      header={
        step === 'otp' ? (
          <ScreenHeader
            title="Verify Mobile Number"
            subtitle={
              hasPendingToken
                ? 'Step 2 of 2 · Warden invite verification'
                : isSignUpMode
                  ? 'Step 2 of 2 · Create owner account'
                  : 'Step 2 of 2 · SMS sign in'
            }
            showBack
            onBackPress={handleChangePhone}
            maxWidth={layout.authMaxWidth}
          />
        ) : undefined
      }
      footer={
        step === 'phone' ? (
          <View style={styles.footerBlock}>
            <AppButton
              label={
                isSendingOtp
                  ? 'Sending OTP...'
                  : hasPendingToken
                    ? 'Verify Invited Number'
                    : isSignUpMode
                      ? 'Continue with OTP'
                      : 'Send OTP to Sign In'
              }
              loading={isSendingOtp}
              disabled={isSendingOtp}
              fullWidth
              onPress={handleSendOtp}
            />
          </View>
        ) : (
          <View style={styles.footerBlock}>
            <AppButton
              label={isVerifyingOtp ? 'Verifying...' : 'Verify & Continue'}
              loading={isVerifyingOtp}
              disabled={
                isVerifyingOtp || isResendingOtp || !isOtpComplete
              }
              fullWidth
              onPress={handleVerifyOtp}
            />
          </View>
        )
      }>
      {step === 'phone' ? (
        <View style={styles.brandHero}>
          <View
            style={[
              styles.brandBadge,
              {
                backgroundColor: colors.primarySurface,
                borderColor: colors.primaryBorder,
              },
            ]}>
            <AppIcon name="building" size="lg" color={colors.primary} />
          </View>
          <View style={styles.brandCopy}>
            <AppText
              variant={layout.isSmallPhone ? 'title' : 'display'}
              color="textPrimary">
              BinRo PG
            </AppText>
            <AppText variant="caption" color="textSecondary">
              PG & Hostel Operations
            </AppText>
          </View>
        </View>
      ) : null}

      {hasPendingToken ? (
        <SurfaceCard
          subtle
          style={{
            ...styles.bannerCard,
            backgroundColor: colors.infoSurface,
            borderColor: colors.infoBorder,
          }}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <AppText variant="caption" color="info" style={styles.bannerText}>
            Verify your invited Indian mobile number (+91) to activate your warden access.
          </AppText>
        </SurfaceCard>
      ) : null}

      {bannerError ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.bannerCard,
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
        <>
          <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
            {!hasPendingToken ? (
              <View
                accessibilityRole="tablist"
                style={[
                  styles.modeSwitchTrack,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: entryMode === 'sign_in' }}
                  disabled={isSendingOtp}
                  onPress={() => handleModeSelect('sign_in')}
                  style={[
                    styles.modeTab,
                    entryMode === 'sign_in' && {
                      backgroundColor: colors.surface,
                      borderColor: colors.primaryBorder,
                    },
                  ]}>
                  <AppText
                    variant="label"
                    color={entryMode === 'sign_in' ? 'primary' : 'textSecondary'}
                    numberOfLines={1}>
                    Sign In
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: entryMode === 'sign_up' }}
                  disabled={isSendingOtp}
                  onPress={() => handleModeSelect('sign_up')}
                  style={[
                    styles.modeTab,
                    entryMode === 'sign_up' && {
                      backgroundColor: colors.surface,
                      borderColor: colors.primaryBorder,
                    },
                  ]}>
                  <AppText
                    variant="label"
                    color={entryMode === 'sign_up' ? 'primary' : 'textSecondary'}
                    numberOfLines={1}>
                    Create Account
                  </AppText>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.cardHeader}>
              <AppText variant="heading" color="textPrimary">
                {hasPendingToken
                  ? 'Verify invited number'
                  : isSignUpMode
                    ? 'Create PG owner account'
                    : 'Sign in to BinRo PG'}
              </AppText>
              <AppText variant="body" color="textSecondary">
                {hasPendingToken
                  ? 'Enter your invited Indian mobile number (+91) to receive an SMS verification code.'
                  : isSignUpMode
                    ? 'Verify your Indian mobile number (+91) with SMS OTP, then add your first PG property.'
                    : 'Enter your registered Indian mobile number (+91). We will send a 6-digit SMS code.'}
              </AppText>
            </View>

            <IndianPhoneField
              value={phoneDigits}
              onChangeDigits={(nextDigits) => {
                setPhoneDigits(nextDigits);
                if (phoneError) setPhoneError(null);
                if (authError) clearAuthError();
              }}
              onSubmitEditing={handleSendOtp}
              editable={!isSendingOtp}
              returnKeyType="done"
              errorText={phoneError}
              helperText={
                isPhoneComplete
                  ? 'Tap below to receive your 6-digit SMS verification code.'
                  : '10-digit Indian mobile number starting with 6, 7, 8, or 9.'
              }
            />
          </SurfaceCard>

          {!hasPendingToken ? (
            <View style={styles.secondaryActionRow}>
              <AppButton
                label="Have a warden invitation? Open link"
                variant="ghost"
                size="sm"
                leadingIcon="staff"
                disabled={isSendingOtp}
                onPress={() => router.push(APP_ROUTES.INVITE)}
              />
            </View>
          ) : null}
        </>
      ) : (
        <SurfaceCard style={{ ...styles.card, padding: layout.cardPadding }}>
          <View style={styles.cardHeader}>
            <AppText variant="heading" color="textPrimary">
              Enter 6-digit code
            </AppText>
            <AppText variant="body" color="textSecondary">
              Sent via SMS to{' '}
              <AppText variant="bodyMedium" color="textPrimary">
                {displayTargetPhone}
              </AppText>
            </AppText>
          </View>

          <OtpCodeInput
            value={otpInput}
            autoFocus
            editable={!isVerifyingOtp && !isResendingOtp}
            onChangeCode={(nextCode) => {
              setOtpInput(nextCode);
              if (otpError) setOtpError(null);
              if (authError) clearAuthError();
            }}
            onSubmitEditing={handleVerifyOtp}
            errorText={otpError}
          />

          <View
            style={[
              styles.otpFooter,
              {
                borderTopColor: colors.divider,
              },
            ]}>
            <View style={styles.resendRow}>
              <View style={styles.resendTextCol}>
                <AppText variant="caption" color="textSecondary">
                  {remainingCooldownSeconds > 0
                    ? `Resend available in ${remainingCooldownSeconds}s`
                    : "Didn't receive the SMS code?"}
                </AppText>
              </View>
              <AppButton
                label={
                  remainingCooldownSeconds > 0
                    ? `Resend (${remainingCooldownSeconds}s)`
                    : 'Resend OTP'
                }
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
  brandHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  brandBadge: {
    width: 52,
    height: 52,
    borderRadius: Radii.lg,
    borderWidth: LayoutConstants.borderWidth,
    justifyContent: 'center',
    alignItems: 'center',
  },
  brandCopy: {
    flex: 1,
    gap: Spacing.xxs,
  },
  card: {
    gap: Spacing.lg,
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    padding: Spacing.xs,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  modeTab: {
    flex: 1,
    minHeight: TouchTargets.compactButtonHeight,
    borderRadius: Radii.sm,
    borderWidth: LayoutConstants.borderWidth,
    borderColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
  },
  cardHeader: {
    gap: Spacing.xs,
  },
  secondaryActionRow: {
    alignItems: 'center',
  },
  verifiedHeader: {
    gap: Spacing.sm,
  },
  phoneSummary: {
    gap: Spacing.xxs,
  },
  bannerCard: {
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
  footerBlock: {
    gap: Spacing.xs,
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
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  resendTextCol: {
    flex: 1,
    minWidth: 140,
  },
});
