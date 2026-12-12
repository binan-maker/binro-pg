import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AuthBackButton,
  IndianPhoneField,
  LegalConsentModal,
} from '@/components/auth';
import { AppIcon, AppText } from '@/components/ui';
import {
  LayoutConstants,
  Radii,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';
import { useAccess } from '@/features/access';
import {
  DEFAULT_PHONE_COUNTRY,
  type LegalDocumentType,
  normalizeIndianPhoneNumber,
  useAuth,
} from '@/features/auth';
import { useOnboarding, validateFullNameField } from '@/features/onboarding';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

const APP_ICON_ASSET = require('../../../assets/images/icon.png');

export default function OwnerSignUpScreen() {
  const { colors, isDark } = useTheme();
  const layout = useResponsiveLayout();
  const {
    user,
    isAuthenticated,
    authError,
    authFlowDraft,
    setAuthFlowDraft,
    sendPhoneOtp,
    signOut,
    clearAuthError,
    recordPreAuthConsent,
    registerVerifiedOwner,
  } = useAuth();
  const { data: onboardingData, refreshStatus: refreshOnboardingStatus } =
    useOnboarding();
  const { refreshAccess } = useAccess();

  const verifiedUserPhone =
    isAuthenticated && user?.phone
      ? normalizeIndianPhoneNumber(user.phone)
      : null;

  const isCaseBAuthenticated = Boolean(
    isAuthenticated &&
      user &&
      !onboardingData?.hasOwnerRegistration &&
      ((authFlowDraft?.origin === 'signup' && authFlowDraft.preVerified) ||
        verifiedUserPhone?.isValid)
  );

  const [ownerName, setOwnerName] = useState(() =>
    authFlowDraft?.origin === 'signup' ? authFlowDraft.ownerFullName : ''
  );
  const [phoneDigits, setPhoneDigits] = useState(() => {
    if (authFlowDraft?.origin === 'signup' && authFlowDraft.phoneDigits) {
      return authFlowDraft.phoneDigits;
    }
    if (verifiedUserPhone?.isValid) {
      return verifiedUserPhone.localNumber;
    }
    return '';
  });
  // Consent checkbox starts checked by default per product preference; users can still uncheck.
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [nameError, setNameError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [isNameFocused, setIsNameFocused] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocumentType | null>(
    null
  );

  const phoneFieldRef = useRef<ComponentRef<typeof TextInput>>(null);
  const actionBusyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (isCaseBAuthenticated && !phoneDigits) {
      if (authFlowDraft?.origin === 'signup' && authFlowDraft.phoneDigits) {
        setPhoneDigits(authFlowDraft.phoneDigits);
      } else if (verifiedUserPhone?.isValid) {
        setPhoneDigits(verifiedUserPhone.localNumber);
      }
    }
  }, [isCaseBAuthenticated, authFlowDraft, verifiedUserPhone, phoneDigits]);

  const heroTintBg = isDark ? '#111B24' : '#F3F7FE';
  const linkBlueColor = isDark ? '#60A5FA' : '#1D6FE9';
  const disabledButtonBg = isDark ? '#26323A' : '#D1D5DB';
  const disabledButtonText = isDark ? '#72848E' : '#374151';

  const platformTag =
    Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android';

  const nameValidation = validateFullNameField(ownerName);
  const phoneValidation = normalizeIndianPhoneNumber(phoneDigits);
  const isUsingPreVerifiedPhone = Boolean(
    isCaseBAuthenticated &&
      verifiedUserPhone?.isValid &&
      phoneValidation.isValid &&
      phoneValidation.e164 === verifiedUserPhone.e164
  );

  const canStartManaging =
    !nameValidation.error &&
    phoneValidation.isValid &&
    consentAccepted &&
    !isSubmitting;

  const handleBack = () => {
    if (actionBusyRef.current || isSubmitting) {
      return;
    }
    clearAuthError();
    if (isAuthenticated) {
      actionBusyRef.current = true;
      setIsSubmitting(true);
      void signOut().finally(() => {
        actionBusyRef.current = false;
        if (mountedRef.current) {
          setIsSubmitting(false);
        }
        router.replace(APP_ROUTES.SIGN_IN);
      });
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(APP_ROUTES.SIGN_IN);
    }
  };

  const handleStartManaging = async () => {
    if (actionBusyRef.current || isSubmitting) {
      return;
    }

    const checkedName = validateFullNameField(ownerName);
    const checkedPhone = normalizeIndianPhoneNumber(phoneDigits);

    if (checkedName.error) {
      setNameError(checkedName.error);
      if (!checkedPhone.isValid) {
        setPhoneError(checkedPhone.error);
      }
      return;
    }

    if (!checkedPhone.isValid) {
      setPhoneError(checkedPhone.error);
      return;
    }

    if (!consentAccepted) {
      setPhoneError(
        'Please accept the Terms of Service & Privacy Policy to continue.'
      );
      return;
    }

    actionBusyRef.current = true;
    setIsSubmitting(true);
    setNameError(null);
    setPhoneError(null);
    clearAuthError();

    try {
      // Case B: mobile number was already OTP-verified on login; register owner directly without re-OTP.
      if (isUsingPreVerifiedPhone) {
        const regRes = await registerVerifiedOwner(checkedName.value);
        if (!mountedRef.current) {
          return;
        }
        if (!regRes.ok) {
          setPhoneError(regRes.error);
          return;
        }

        const outcome = regRes.outcome;
        if (outcome.status === 'already_registered') {
          const notice =
            'This mobile number already has a BinRo PG account. Please log in.';
          await signOut();
          if (!mountedRef.current) {
            return;
          }
          setAuthFlowDraft({
            origin: 'login',
            phoneDigits: checkedPhone.localNumber,
            phoneE164: checkedPhone.e164,
            ownerFullName: '',
            consentAccepted: true,
            noticeMessage: notice,
          });
          router.replace(APP_ROUTES.SIGN_IN);
          return;
        }

        if (outcome.status === 'pending_owner_claim') {
          await Promise.all([
            refreshOnboardingStatus(),
            refreshAccess({ forceFresh: true }),
          ]);
          if (!mountedRef.current) {
            return;
          }
          setAuthFlowDraft(null);
          router.replace(APP_ROUTES.NO_ACCESS);
          return;
        }

        await Promise.all([
          refreshOnboardingStatus(),
          refreshAccess({ forceFresh: true }),
        ]);
        if (!mountedRef.current) {
          return;
        }
        router.replace(APP_ROUTES.OWNER_ONBOARDING);
        return;
      }

      // Standard signup (or Case B user changed to a different phone number -> sign out old session first).
      if (isAuthenticated) {
        const signOutRes = await signOut();
        if (!signOutRes.ok) {
          setPhoneError(
            signOutRes.error ?? 'Unable to switch mobile numbers right now.'
          );
          return;
        }
      }

      const consentOutcome = await recordPreAuthConsent({
        phoneInput: checkedPhone.e164,
        accepted: true,
        platform: platformTag,
      });

      if (!consentOutcome.ok) {
        setPhoneError(consentOutcome.error);
        return;
      }

      const result = await sendPhoneOtp(checkedPhone.e164);
      if (result.ok) {
        setAuthFlowDraft({
          origin: 'signup',
          ownerFullName: checkedName.value,
          phoneDigits: checkedPhone.localNumber,
          phoneE164: result.normalizedPhone ?? checkedPhone.e164,
          consentAccepted: true,
          preVerified: false,
          noticeMessage: null,
        });
        router.push(APP_ROUTES.VERIFY_OTP);
      } else {
        setPhoneError(result.error ?? 'Unable to send OTP right now.');
      }
    } finally {
      actionBusyRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const preVerifiedNotice = isUsingPreVerifiedPhone
    ? authFlowDraft?.noticeMessage ??
      'Mobile number verified. Enter your owner name to create your BinRo PG owner account.'
    : null;
  const bannerError = !nameError && !phoneError ? authError : null;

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
                paddingBottom: layout.isCompactHeight ? Spacing.lg : Spacing.xxl,
              },
            ]}>
            <View
              style={[
                styles.maxWidthInner,
                { maxWidth: layout.authMaxWidth },
              ]}>
              <View style={styles.topBackRow}>
                <AuthBackButton
                  accessibilityLabel="Back to login"
                  disabled={isSubmitting}
                  onPress={handleBack}
                />
              </View>

              <View
                style={[
                  styles.centerBrandBlock,
                  {
                    marginTop: layout.isCompactHeight ? Spacing.md : Spacing.xl,
                  },
                ]}>
                <View
                  style={[
                    styles.centerLogoFrame,
                    {
                      backgroundColor: colors.surface,
                      borderColor: isDark ? colors.border : '#E2E8F0',
                    },
                  ]}>
                  <Image
                    source={APP_ICON_ASSET}
                    style={styles.centerLogoImage}
                    contentFit="contain"
                    accessibilityLabel="BinRo PG logo"
                  />
                </View>

                <AppText
                  variant={layout.isSmallPhone ? 'heading' : 'title'}
                  color="textPrimary"
                  style={styles.taglineText}>
                  From Today, Run Your PG{'\n'}Like a Pro Owner
                </AppText>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.lowerBodySection,
              {
                backgroundColor: colors.surface,
                paddingHorizontal: layout.horizontalPadding,
                paddingTop: layout.isCompactHeight ? Spacing.lg : Spacing.xxl,
                paddingBottom: Spacing.xxl,
              },
            ]}>
            <View
              style={[
                styles.lowerBodyInner,
                { maxWidth: layout.authMaxWidth },
              ]}>
              <View style={styles.formSection}>
                {preVerifiedNotice ? (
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
                      {preVerifiedNotice}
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

                <View style={styles.fieldGroup}>
                  <AppText variant="bodyMedium" color="textPrimary">
                    Owner Name
                  </AppText>
                  <View
                    style={[
                      styles.textFieldShell,
                      {
                        borderColor: nameError
                          ? colors.error
                          : isNameFocused
                            ? colors.primary
                            : colors.borderStrong,
                        borderWidth:
                          isNameFocused || Boolean(nameError)
                            ? 1.5
                            : LayoutConstants.borderWidth,
                        backgroundColor: isSubmitting
                          ? colors.surfaceSubtle
                          : colors.surface,
                      },
                    ]}>
                    <TextInput
                      accessibilityLabel="Owner Name"
                      accessibilityHint="Enter your full name"
                      editable={!isSubmitting}
                      value={ownerName}
                      onChangeText={(text) => {
                        setOwnerName(text);
                        if (nameError) setNameError(null);
                        if (authError) clearAuthError();
                      }}
                      onFocus={() => setIsNameFocused(true)}
                      onBlur={() => setIsNameFocused(false)}
                      onSubmitEditing={() => {
                        if (isUsingPreVerifiedPhone && canStartManaging) {
                          void handleStartManaging();
                        } else {
                          phoneFieldRef.current?.focus();
                        }
                      }}
                      autoCapitalize="words"
                      autoComplete="name"
                      textContentType="name"
                      returnKeyType={isUsingPreVerifiedPhone ? 'done' : 'next'}
                      maxLength={120}
                      placeholder="Enter your full name"
                      placeholderTextColor={colors.textMuted}
                      selectionColor={colors.primary}
                      underlineColorAndroid="transparent"
                      style={[
                        styles.nameInput,
                        Typography.body,
                        {
                          color: isSubmitting
                            ? colors.textSecondary
                            : colors.textPrimary,
                        },
                      ]}
                    />
                  </View>
                  {nameError ? (
                    <AppText
                      variant="caption"
                      color="error"
                      accessibilityLiveRegion="polite">
                      {nameError}
                    </AppText>
                  ) : null}
                </View>

                <View style={styles.fieldGroup}>
                  <AppText variant="bodyMedium" color="textPrimary">
                    Mobile Number
                  </AppText>
                  <IndianPhoneField
                    ref={phoneFieldRef}
                    value={phoneDigits}
                    country={DEFAULT_PHONE_COUNTRY}
                    onChangeDigits={(nextDigits) => {
                      setPhoneDigits(nextDigits);
                      if (phoneError) setPhoneError(null);
                      if (authError) clearAuthError();
                    }}
                    onSubmitEditing={() => {
                      if (canStartManaging) {
                        void handleStartManaging();
                      }
                    }}
                    editable={!isSubmitting}
                    returnKeyType="done"
                    errorText={phoneError}
                  />
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Start Managing"
                  accessibilityState={{
                    disabled: !canStartManaging,
                    busy: isSubmitting,
                  }}
                  disabled={!canStartManaging}
                  onPress={() => {
                    void handleStartManaging();
                  }}
                  style={({ pressed }) => [
                    styles.primarySubmitButton,
                    {
                      backgroundColor: !canStartManaging
                        ? disabledButtonBg
                        : pressed
                          ? colors.primaryPressed
                          : colors.primary,
                    },
                  ]}>
                  {isSubmitting ? (
                    <View style={styles.buttonContentRow}>
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                      <AppText variant="subheading" color="onPrimary">
                        {isUsingPreVerifiedPhone
                          ? 'Creating Account...'
                          : 'Sending OTP...'}
                      </AppText>
                    </View>
                  ) : (
                    <AppText
                      variant="subheading"
                      style={{
                        color: canStartManaging
                          ? colors.onPrimary
                          : disabledButtonText,
                      }}>
                      Start Managing
                    </AppText>
                  )}
                </Pressable>

                <View style={styles.consentCenteredBlock}>
                  <View style={styles.consentCheckboxRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel="Agree to Terms of Service and Privacy Policy"
                      accessibilityState={{ checked: consentAccepted }}
                      disabled={isSubmitting}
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
                        if (!isSubmitting) {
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

              <View style={styles.wardenRow}>
                <AppText variant="body" color="textSecondary">
                  {'Warden? '}
                </AppText>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Join your PG"
                  disabled={isSubmitting}
                  hitSlop={8}
                  onPress={() => router.push(APP_ROUTES.INVITE)}
                  style={styles.wardenLinkButton}>
                  <AppText
                    variant="bodyMedium"
                    style={{ color: linkBlueColor }}>
                    Join your PG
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
  topBackRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  centerBrandBlock: {
    alignItems: 'center',
    gap: Spacing.lg,
  },
  centerLogoFrame: {
    width: 68,
    height: 68,
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  centerLogoImage: {
    width: 56,
    height: 56,
  },
  taglineText: {
    textAlign: 'center',
    maxWidth: 320,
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
  fieldGroup: {
    gap: Spacing.xs,
  },
  textFieldShell: {
    minHeight: 54,
    borderRadius: Radii.md,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  nameInput: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: TouchTargets.inputHeight,
  },
  primarySubmitButton: {
    minHeight: 52,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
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
  wardenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    paddingTop: Spacing.sm,
    minHeight: TouchTargets.minimum,
  },
  wardenLinkButton: {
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
});
