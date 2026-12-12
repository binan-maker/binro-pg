import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthBackButton, OtpCodeInput } from '@/components/auth';
import { ScreenContainer } from '@/components/layout';
import { AppButton, AppIcon, AppText, LoadingState } from '@/components/ui';
import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import {
  OTP_CODE_LENGTH,
  formatIndianPhoneDisplay,
  getOtpDeliveryPresentation,
  useAuth,
  useOtpCooldown,
  validateOtpCode,
} from '@/features/auth';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

export default function VerifyOtpScreen() {
  const { colors, isDark } = useTheme();
  const layout = useResponsiveLayout();
  const {
    isLoading,
    isAuthenticated,
    authError,
    resendCooldownEndsAtMs,
    otpDeliveryChannel,
    authFlowDraft,
    verifyPhoneOtp,
    resendPhoneOtp,
    clearAuthError,
    clearPendingConsent,
  } = useAuth();

  const remainingCooldownSeconds = useOtpCooldown(resendCooldownEndsAtMs);
  const deliveryPresentation = getOtpDeliveryPresentation(otpDeliveryChannel);

  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);

  const actionBusyRef = useRef(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !authFlowDraft) {
      router.replace(APP_ROUTES.SIGN_IN);
    }
  }, [isLoading, isAuthenticated, authFlowDraft]);

  const heroTintBg = isDark ? '#111B24' : '#F3F7FE';
  const linkBlueColor = isDark ? '#60A5FA' : '#1D6FE9';
  const resendRedColor = isDark ? '#F87171' : '#B91C1C';
  const disabledButtonBg = isDark ? '#26323A' : '#D1D5DB';
  const disabledButtonText = isDark ? '#72848E' : '#374151';

  const navigateBackToOrigin = () => {
    if (actionBusyRef.current || isVerifyingOtp || isResendingOtp) {
      return;
    }

    setOtpInput('');
    setOtpError(null);
    clearAuthError();
    clearPendingConsent();

    if (router.canGoBack()) {
      router.back();
      return;
    }

    if (authFlowDraft?.origin === 'signup') {
      router.replace(APP_ROUTES.SIGN_UP);
    } else if (authFlowDraft?.origin === 'invite') {
      router.replace(APP_ROUTES.INVITE);
    } else {
      router.replace(APP_ROUTES.SIGN_IN);
    }
  };

  const handleVerifyOtp = async () => {
    if (actionBusyRef.current || isVerifyingOtp || isResendingOtp) {
      return;
    }

    const targetPhone = authFlowDraft?.phoneE164 ?? authFlowDraft?.phoneDigits ?? '';
    if (!targetPhone) {
      navigateBackToOrigin();
      return;
    }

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

    const targetPhone = authFlowDraft?.phoneE164 ?? authFlowDraft?.phoneDigits ?? '';
    if (!targetPhone) {
      navigateBackToOrigin();
      return;
    }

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

  if (isLoading || isAuthenticated) {
    return (
      <ScreenContainer centered maxWidth={layout.authMaxWidth}>
        <LoadingState
          title="Completing verification..."
          description="Opening your BinRo PG workspace."
        />
      </ScreenContainer>
    );
  }

  if (!authFlowDraft) {
    return (
      <ScreenContainer centered maxWidth={layout.authMaxWidth}>
        <View style={styles.missingDraftBlock}>
          <AppText variant="heading" color="textPrimary">
            Enter your mobile number
          </AppText>
          <AppText variant="body" color="textSecondary">
            Request a verification code first before verifying OTP.
          </AppText>
          <AppButton
            label="Go to Login"
            fullWidth
            onPress={() => router.replace(APP_ROUTES.SIGN_IN)}
          />
        </View>
      </ScreenContainer>
    );
  }

  const displayPhone = formatIndianPhoneDisplay(authFlowDraft.phoneE164);
  const isOtpComplete = otpInput.length === OTP_CODE_LENGTH;
  const canVerifyOtp = isOtpComplete && !isVerifyingOtp && !isResendingOtp;
  const bannerError = !otpError ? authError : null;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.safeArea, { backgroundColor: heroTintBg }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={[styles.flex, { backgroundColor: heroTintBg }]}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}>
          <View
            style={[
              styles.contentShell,
              {
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: layout.isCompactHeight ? Spacing.md : Spacing.lg,
                paddingBottom: Spacing.xxl,
              },
            ]}>
            <View
              style={[
                styles.maxWidthInner,
                { maxWidth: layout.authMaxWidth },
              ]}>
              <View style={styles.topBackRow}>
                <AuthBackButton
                  accessibilityLabel="Go back and edit mobile number"
                  disabled={isVerifyingOtp || isResendingOtp}
                  onPress={navigateBackToOrigin}
                />
              </View>

              <View
                style={[
                  styles.otpContentStack,
                  {
                    marginTop: layout.isCompactHeight
                      ? Spacing.xl
                      : Spacing.xxxl,
                  },
                ]}>
                <View style={styles.deliveryCopyBlock}>
                  <AppText variant="body" color="textPrimary" style={styles.deliveryParagraph}>
                    {`${deliveryPresentation.sentMessagePrefix} `}
                    <AppText
                      variant="bodyMedium"
                      style={[styles.inlinePhoneText, { color: linkBlueColor }]}>
                      {displayPhone}
                    </AppText>
                    {'  '}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Edit phone number"
                      disabled={isVerifyingOtp || isResendingOtp}
                      hitSlop={10}
                      onPress={navigateBackToOrigin}
                      style={styles.inlineEditButton}>
                      <AppIcon
                        name="edit"
                        size={17}
                        color={colors.textPrimary}
                      />
                    </Pressable>
                  </AppText>
                </View>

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
                    <AppText
                      variant="caption"
                      color="error"
                      style={styles.bannerText}>
                      {bannerError}
                    </AppText>
                  </View>
                ) : null}

                <OtpCodeInput
                  value={otpInput}
                  autoFocus
                  channel={otpDeliveryChannel}
                  editable={!isVerifyingOtp && !isResendingOtp}
                  onChangeCode={(nextCode) => {
                    setOtpInput(nextCode);
                    if (otpError) setOtpError(null);
                    if (authError) clearAuthError();
                  }}
                  onSubmitEditing={() => {
                    if (canVerifyOtp) {
                      void handleVerifyOtp();
                    }
                  }}
                  errorText={otpError}
                />

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Verify OTP"
                  accessibilityState={{
                    disabled: !canVerifyOtp,
                    busy: isVerifyingOtp,
                  }}
                  disabled={!canVerifyOtp}
                  onPress={() => {
                    void handleVerifyOtp();
                  }}
                  style={({ pressed }) => [
                    styles.primarySubmitButton,
                    {
                      backgroundColor: !canVerifyOtp
                        ? disabledButtonBg
                        : pressed
                          ? colors.primaryPressed
                          : colors.primary,
                    },
                  ]}>
                  {isVerifyingOtp ? (
                    <View style={styles.buttonContentRow}>
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                      <AppText variant="subheading" color="onPrimary">
                        Verifying...
                      </AppText>
                    </View>
                  ) : (
                    <AppText
                      variant="subheading"
                      style={{
                        color: canVerifyOtp
                          ? colors.onPrimary
                          : disabledButtonText,
                      }}>
                      Verify OTP
                    </AppText>
                  )}
                </Pressable>

                <View style={styles.otpResendContainer}>
                  {remainingCooldownSeconds > 0 ? (
                    <AppText variant="caption" color="textSecondary">
                      Resend code in {remainingCooldownSeconds}s
                    </AppText>
                  ) : (
                    <View style={styles.resendActionInline}>
                      <AppText variant="body" color="textPrimary">
                        {"Didn't receive code? "}
                      </AppText>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Resend OTP"
                        disabled={isVerifyingOtp || isResendingOtp}
                        hitSlop={8}
                        onPress={() => {
                          void handleResendOtp();
                        }}
                        style={styles.resendLinkButton}>
                        {isResendingOtp ? (
                          <ActivityIndicator
                            size="small"
                            color={resendRedColor}
                          />
                        ) : (
                          <AppText
                            variant="bodyMedium"
                            style={[
                              styles.resendUnderlineText,
                              { color: resendRedColor },
                            ]}>
                            Resend
                          </AppText>
                        )}
                      </Pressable>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  contentShell: {
    flex: 1,
  },
  maxWidthInner: {
    width: '100%',
    alignSelf: 'center',
  },
  topBackRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  otpContentStack: {
    gap: Spacing.xxl,
  },
  deliveryCopyBlock: {
    paddingRight: Spacing.sm,
  },
  deliveryParagraph: {
    lineHeight: 24,
  },
  inlinePhoneText: {
    fontVariant: ['tabular-nums'],
  },
  inlineEditButton: {
    transform: [{ translateY: 2 }],
  },
  primarySubmitButton: {
    minHeight: 52,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
  },
  buttonContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  otpResendContainer: {
    alignItems: 'center',
    minHeight: TouchTargets.compactButtonHeight,
    justifyContent: 'center',
  },
  resendActionInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  resendLinkButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxs,
  },
  resendUnderlineText: {
    textDecorationLine: 'underline',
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
  missingDraftBlock: {
    gap: Spacing.md,
    alignItems: 'center',
  },
});
