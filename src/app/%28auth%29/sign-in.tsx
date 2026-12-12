import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  IndianPhoneField,
  LegalConsentModal,
  LoginHeroIllustration,
  WhatsAppHelpButton,
} from '@/components/auth';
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
  DEFAULT_PHONE_COUNTRY,
  type LegalDocumentType,
  formatIndianPhoneDisplay,
  normalizeIndianPhoneNumber,
  useAuth,
} from '@/features/auth';
import { useWardenInvite } from '@/features/invitations';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

const APP_ICON_ASSET = require('../../../assets/images/icon.png');

export default function SignInScreen() {
  const { colors, isDark } = useTheme();
  const layout = useResponsiveLayout();
  const {
    user,
    isLoading,
    isAuthenticated,
    authError,
    authFlowDraft,
    setAuthFlowDraft,
    sendPhoneOtp,
    signOut,
    clearAuthError,
    recordPreAuthConsent,
    clearPendingConsent,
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

  const [phoneDigits, setPhoneDigits] = useState(() =>
    authFlowDraft?.origin === 'login' ? authFlowDraft.phoneDigits : ''
  );
  // Consent checkbox starts checked by default per product preference; users can still uncheck.
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocumentType | null>(
    null
  );
  const [showHelpDialog, setShowHelpDialog] = useState(false);

  const actionBusyRef = useRef(false);

  const loginDraftNotice =
    authFlowDraft?.origin === 'login' ? authFlowDraft.noticeMessage ?? null : null;

  useEffect(() => {
    if (
      authFlowDraft?.origin === 'login' &&
      authFlowDraft.phoneDigits &&
      authFlowDraft.phoneDigits !== phoneDigits &&
      authFlowDraft.noticeMessage
    ) {
      setPhoneDigits(authFlowDraft.phoneDigits);
    }
  }, [authFlowDraft, phoneDigits]);

  const heroTintBg = isDark ? '#111B24' : '#F3F7FE';
  const linkBlueColor = isDark ? '#60A5FA' : '#1D6FE9';
  const signUpRedColor = isDark ? '#F87171' : '#C81E1E';
  const disabledButtonBg = isDark ? '#26323A' : '#D1D5DB';
  const disabledButtonText = isDark ? '#72848E' : '#374151';

  const platformTag =
    Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android';

  const handleSendOtp = async () => {
    if (actionBusyRef.current || isSendingOtp) {
      return;
    }

    const validation = normalizeIndianPhoneNumber(phoneDigits);
    if (!validation.isValid) {
      setPhoneError(validation.error);
      return;
    }

    if (!consentAccepted) {
      setPhoneError(
        'Please accept the Terms of Service & Privacy Policy to continue.'
      );
      return;
    }

    actionBusyRef.current = true;
    setIsSendingOtp(true);
    setPhoneError(null);
    clearAuthError();

    try {
      const consentOutcome = await recordPreAuthConsent({
        phoneInput: validation.e164,
        accepted: true,
        platform: platformTag,
      });

      if (!consentOutcome.ok) {
        setPhoneError(consentOutcome.error);
        return;
      }

      const result = await sendPhoneOtp(validation.e164);
      if (result.ok) {
        setAuthFlowDraft({
          origin: 'login',
          phoneDigits: validation.localNumber,
          phoneE164: result.normalizedPhone ?? validation.e164,
          ownerFullName: '',
          consentAccepted: true,
          noticeMessage: null,
        });
        router.push(APP_ROUTES.VERIFY_OTP);
      } else {
        setPhoneError(result.error ?? 'Unable to send OTP right now.');
      }
    } finally {
      actionBusyRef.current = false;
      setIsSendingOtp(false);
    }
  };

  const handleSignOut = async () => {
    if (actionBusyRef.current || isSigningOut) {
      return;
    }

    actionBusyRef.current = true;
    setIsSigningOut(true);
    clearAuthError();
    clearPendingConsent();

    try {
      const result = await signOut();
      if (result.ok) {
        setPhoneError(null);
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
    const hasRegisteredOwner = Boolean(onboardingData?.hasOwnerRegistration);
    const hasPendingClaim = (onboardingData?.pendingOwnerClaimCount ?? 0) > 0;
    const isBlocked = Boolean(onboardingData?.isBlocked);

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
              label={
                isSetupComplete
                  ? 'Account Ready'
                  : hasRegisteredOwner
                    ? 'Onboarding Needed'
                    : 'Registration Required'
              }
              tone={isSetupComplete ? 'success' : 'info'}
            />
            <AppText variant="heading" color="textPrimary">
              {isSetupComplete
                ? 'Signed in to BinRo PG'
                : hasRegisteredOwner
                  ? 'Complete your owner setup'
                  : 'Complete owner registration'}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {isSetupComplete
                ? 'Your mobile number is verified and ready.'
                : hasRegisteredOwner
                  ? 'Your mobile number is verified. Add your full name and first PG property details to get started.'
                  : 'Your mobile number is verified. Enter your owner name to create your owner account.'}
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
            ) : hasPendingIncomingTransfer && !isBlocked ? (
              <AppButton
                label="Review Incoming Ownership Transfer"
                disabled={isSigningOut}
                fullWidth
                onPress={() =>
                  router.replace(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER)
                }
              />
            ) : hasRegisteredOwner && !hasPendingClaim && !isBlocked ? (
              <AppButton
                label="Continue Owner Setup"
                disabled={isSigningOut}
                fullWidth
                onPress={() => router.replace(APP_ROUTES.OWNER_ONBOARDING)}
              />
            ) : !hasPendingClaim && !isBlocked ? (
              <AppButton
                label="Complete Owner Registration"
                disabled={isSigningOut}
                fullWidth
                onPress={() => router.replace(APP_ROUTES.SIGN_UP)}
              />
            ) : (
              <AppButton
                label="Check Account Access"
                disabled={isSigningOut}
                fullWidth
                onPress={() => router.replace(APP_ROUTES.NO_ACCESS)}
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

  const isPhoneValid = normalizeIndianPhoneNumber(phoneDigits).isValid;
  const canSubmitSendOtp = isPhoneValid && consentAccepted && !isSendingOtp;
  const bannerError = !phoneError ? authError : null;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.safeArea, { backgroundColor: heroTintBg }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={[styles.flex, { backgroundColor: colors.surface }]}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}>
          <View
            style={[
              styles.upperHeroSection,
              {
                backgroundColor: heroTintBg,
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: layout.isCompactHeight ? Spacing.md : Spacing.lg,
                paddingBottom: layout.isCompactHeight ? Spacing.md : Spacing.xl,
              },
            ]}>
            <View
              style={[
                styles.maxWidthInner,
                { maxWidth: layout.authMaxWidth },
              ]}>
              <View style={styles.topHeaderBar}>
                <View style={styles.logoFrame}>
                  <Image
                    source={APP_ICON_ASSET}
                    style={styles.logoImage}
                    contentFit="contain"
                    accessibilityLabel="BinRo PG logo"
                  />
                </View>

                <WhatsAppHelpButton
                  disabled={isSendingOtp}
                  onPress={() => setShowHelpDialog(true)}
                />
              </View>

              <View
                style={[
                  styles.taglineContainer,
                  {
                    marginTop: layout.isCompactHeight ? Spacing.md : Spacing.xl,
                  },
                ]}>
                <AppText
                  variant={layout.isSmallPhone ? 'heading' : 'title'}
                  color="textPrimary"
                  style={styles.taglineText}>
                  Super App to Manage Your{'\n'}PG & Tenants Easily
                </AppText>
              </View>

              <View
                style={[
                  styles.illustrationContainer,
                  {
                    marginTop: layout.isCompactHeight ? Spacing.md : Spacing.lg,
                  },
                ]}>
                <LoginHeroIllustration compact={layout.isCompactHeight} />
              </View>
            </View>
          </View>

          <View
            style={[
              styles.lowerBodySection,
              {
                backgroundColor: colors.surface,
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: layout.isCompactHeight ? Spacing.lg : Spacing.xl,
                paddingBottom: Spacing.xxl,
              },
            ]}>
            <View
              style={[
                styles.lowerBodyInner,
                { maxWidth: layout.authMaxWidth },
              ]}>
              <View style={styles.formSection}>
                {loginDraftNotice ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.bannerCard,
                      {
                        backgroundColor: colors.infoSurface,
                        borderColor: colors.infoBorder,
                      },
                    ]}>
                    <AppIcon name="info" size="sm" color={colors.info} />
                    <AppText
                      variant="caption"
                      color="info"
                      style={styles.bannerText}>
                      {loginDraftNotice}
                    </AppText>
                  </View>
                ) : null}

                {hasPendingToken ? (
                  <View
                    style={[
                      styles.bannerCard,
                      {
                        backgroundColor: colors.infoSurface,
                        borderColor: colors.infoBorder,
                      },
                    ]}>
                    <AppIcon name="info" size="sm" color={colors.info} />
                    <AppText
                      variant="caption"
                      color="info"
                      style={styles.bannerText}>
                      Verify your invited Indian mobile number (+91) to activate
                      your warden access.
                    </AppText>
                  </View>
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
                    <AppText
                      variant="caption"
                      color="error"
                      style={styles.bannerText}>
                      {bannerError}
                    </AppText>
                  </View>
                ) : null}

                <View style={styles.phoneBlock}>
                  <AppText variant="bodyMedium" color="textPrimary">
                    Login with Phone number
                  </AppText>

                  <IndianPhoneField
                    value={phoneDigits}
                    country={DEFAULT_PHONE_COUNTRY}
                    onChangeDigits={(nextDigits) => {
                      setPhoneDigits(nextDigits);
                      if (phoneError) setPhoneError(null);
                      if (authError) clearAuthError();
                      if (authFlowDraft?.origin === 'login' && authFlowDraft.noticeMessage) {
                        setAuthFlowDraft({
                          ...authFlowDraft,
                          phoneDigits: nextDigits,
                          noticeMessage: null,
                        });
                      }
                    }}
                    onSubmitEditing={() => {
                      if (canSubmitSendOtp) {
                        void handleSendOtp();
                      }
                    }}
                    editable={!isSendingOtp}
                    returnKeyType="done"
                    errorText={phoneError}
                  />
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send OTP"
                  accessibilityState={{
                    disabled: !canSubmitSendOtp,
                    busy: isSendingOtp,
                  }}
                  disabled={!canSubmitSendOtp}
                  onPress={() => {
                    void handleSendOtp();
                  }}
                  style={({ pressed }) => [
                    styles.primarySubmitButton,
                    {
                      backgroundColor: !canSubmitSendOtp
                        ? disabledButtonBg
                        : pressed
                          ? colors.primaryPressed
                          : colors.primary,
                    },
                  ]}>
                  {isSendingOtp ? (
                    <View style={styles.buttonContentRow}>
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                      <AppText variant="subheading" color="onPrimary">
                        Sending OTP...
                      </AppText>
                    </View>
                  ) : (
                    <AppText
                      variant="subheading"
                      style={{
                        color: canSubmitSendOtp
                          ? colors.onPrimary
                          : disabledButtonText,
                      }}>
                      Send OTP
                    </AppText>
                  )}
                </Pressable>

                <View style={styles.consentCenteredBlock}>
                  <View style={styles.consentCheckboxRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel="Agree to Terms of Service and Privacy Policy"
                      accessibilityState={{ checked: consentAccepted }}
                      disabled={isSendingOtp}
                      onPress={() => {
                        setConsentAccepted((prev) => !prev);
                        if (phoneError) setPhoneError(null);
                      }}
                      hitSlop={8}
                      style={styles.checkboxHitTarget}>
                      <View
                        style={[
                          styles.checkboxBox,
                          {
                            borderColor: consentAccepted
                              ? linkBlueColor
                              : colors.borderStrong,
                            backgroundColor: consentAccepted
                              ? linkBlueColor
                              : colors.surface,
                          },
                        ]}>
                        {consentAccepted ? (
                          <AppIcon
                            name="check"
                            size={14}
                            color={colors.onPrimary}
                          />
                        ) : null}
                      </View>
                    </Pressable>

                    <AppText
                      variant="caption"
                      color="textPrimary"
                      onPress={() => {
                        if (!isSendingOtp) {
                          setConsentAccepted((prev) => !prev);
                          if (phoneError) setPhoneError(null);
                        }
                      }}>
                      By continuing you agree to our
                    </AppText>
                  </View>

                  <View style={styles.legalLinksCenteredRow}>
                    <AppText
                      variant="caption"
                      accessibilityRole="link"
                      onPress={() => setActiveLegalDoc('terms')}
                      style={[styles.legalLink, { color: linkBlueColor }]}>
                      Terms of Service
                    </AppText>
                    <AppText variant="caption" style={{ color: linkBlueColor }}>
                      {' '}
                      &{' '}
                    </AppText>
                    <AppText
                      variant="caption"
                      accessibilityRole="link"
                      onPress={() => setActiveLegalDoc('privacy')}
                      style={[styles.legalLink, { color: linkBlueColor }]}>
                      Privacy Policy
                    </AppText>
                  </View>
                </View>
              </View>

              <View style={styles.bottomSignUpRow}>
                <AppText variant="body" color="textPrimary">
                  {"Don't have an account? "}
                </AppText>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Sign Up"
                  disabled={isSendingOtp}
                  hitSlop={8}
                  onPress={() => router.push(APP_ROUTES.SIGN_UP)}
                  style={styles.signUpLinkButton}>
                  <AppText
                    variant="bodyMedium"
                    style={{ color: signUpRedColor }}>
                    Sign Up
                  </AppText>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <LegalConsentModal
        documentType={activeLegalDoc}
        onClose={() => setActiveLegalDoc(null)}
      />

      <Modal
        visible={showHelpDialog}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowHelpDialog(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss help dialog"
          onPress={() => setShowHelpDialog(false)}
          style={[
            styles.modalBackdrop,
            {
              backgroundColor: colors.overlayBackdrop,
              padding: layout.modalBackdropPadding,
            },
          ]}>
          <Pressable
            onPress={(event) => event.stopPropagation()}
            style={[
              styles.helpDialog,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxWidth: 400,
                padding: layout.modalCardPadding,
              },
            ]}>
            <View style={styles.helpDialogHeader}>
              <AppText variant="heading" color="textPrimary">
                Help & Support
              </AppText>
              <AppText variant="body" color="textSecondary">
                Direct WhatsApp support is not yet connected in this version.
                Enter your 10-digit Indian mobile number to sign in, tap Sign Up
                to create a new PG owner account, or open a warden invitation
                link shared by your PG owner.
              </AppText>
            </View>
            <AppButton
              label="Close"
              fullWidth
              onPress={() => setShowHelpDialog(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>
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
  maxWidthInner: {
    width: '100%',
    alignSelf: 'center',
  },
  upperHeroSection: {
    width: '100%',
  },
  topHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  logoFrame: {
    width: 46,
    height: 46,
    borderRadius: Radii.md,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoImage: {
    width: 44,
    height: 44,
  },
  taglineContainer: {
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
  },
  taglineText: {
    textAlign: 'center',
    maxWidth: 340,
  },
  illustrationContainer: {
    width: '100%',
  },
  lowerBodySection: {
    flex: 1,
  },
  lowerBodyInner: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xl,
  },
  formSection: {
    gap: Spacing.lg,
  },
  phoneBlock: {
    gap: Spacing.sm,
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
  consentCenteredBlock: {
    alignItems: 'center',
    gap: 2,
  },
  consentCheckboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  checkboxHitTarget: {
    minWidth: 32,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  legalLinksCenteredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  legalLink: {
    fontWeight: '600',
  },
  bottomSignUpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    paddingTop: Spacing.md,
    minHeight: TouchTargets.minimum,
  },
  signUpLinkButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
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
  card: {
    gap: Spacing.lg,
  },
  verifiedHeader: {
    gap: Spacing.sm,
  },
  phoneSummary: {
    gap: Spacing.xxs,
  },
  actionStack: {
    gap: Spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  helpDialog: {
    width: '100%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.lg,
  },
  helpDialogHeader: {
    gap: Spacing.sm,
  },
});
