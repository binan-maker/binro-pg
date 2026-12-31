import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
} from '@/components/ui/keyboard-aware-form';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import {
  INDIA_COUNTRY_CODE,
  INDIA_PHONE_DIGIT_LENGTH,
  MAX_NAME_LENGTH,
  extractIndianPhoneDigits,
  filterPhoneInput,
  validateOnboardingForm,
  type OnboardingFieldErrors,
} from '@/lib/onboarding';

/**
 * Mandatory one-time onboarding screen shown immediately after Google sign-in
 * whenever the authenticated user's Supabase profile is missing or incomplete.
 *
 * Collects ONLY:
 * - First Name (required)
 * - Middle Name (optional)
 * - Last Name (optional)
 * - Phone Number (required, 10 Indian digits with fixed +91 prefix)
 */
export function OnboardingScreen() {
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="onboardingScreenBgGrad" />
      <KeyboardAwareForm bottomSafeAreaInset={insets.bottom}>
        <OnboardingFormContent />
      </KeyboardAwareForm>
    </SafeAreaView>
  );
}

function OnboardingFormContent() {
  const { user, profile, isSavingProfile, saveOnboardingProfile } = useAuth();
  const { isKeyboardVisible, scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();
  const { width: windowWidth } = useWindowDimensions();
  const isCompact = windowWidth < 360;

  const currentUserId = user?.id ?? null;
  const matchedProfile =
    profile && currentUserId && profile.user_id === currentUserId ? profile : null;

  const [firstName, setFirstName] = useState(() => matchedProfile?.first_name ?? '');
  const [middleName, setMiddleName] = useState(() => matchedProfile?.middle_name ?? '');
  const [lastName, setLastName] = useState(() => matchedProfile?.last_name ?? '');
  const [phoneDigits, setPhoneDigits] = useState(() =>
    extractIndianPhoneDigits(matchedProfile?.phone_number)
  );
  const [fieldErrors, setFieldErrors] = useState<OnboardingFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(currentUserId);
  const prefilledForUserRef = useRef<string | null>(matchedProfile ? currentUserId : null);

  const firstNameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const middleNameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const lastNameRef = useRef<ComponentRef<typeof TextInput>>(null);
  const phoneRef = useRef<ComponentRef<typeof TextInput>>(null);

  // Reset form completely whenever the authenticated account switches.
  useEffect(() => {
    if (lastUserIdRef.current !== currentUserId) {
      lastUserIdRef.current = currentUserId;
      prefilledForUserRef.current = null;
      submittingRef.current = false;
      setFirstName('');
      setMiddleName('');
      setLastName('');
      setPhoneDigits('');
      setFieldErrors({});
      setSubmitError(null);
    }

    if (matchedProfile && currentUserId && prefilledForUserRef.current !== currentUserId) {
      prefilledForUserRef.current = currentUserId;
      setFirstName(matchedProfile.first_name ?? '');
      setMiddleName(matchedProfile.middle_name ?? '');
      setLastName(matchedProfile.last_name ?? '');
      setPhoneDigits(extractIndianPhoneDigits(matchedProfile.phone_number));
    }
  }, [currentUserId, matchedProfile]);

  const handleChangeFirstName = (text: string) => {
    setFirstName(text);
    setSubmitError(null);
    if (fieldErrors.firstName) {
      setFieldErrors((prev) => ({ ...prev, firstName: undefined }));
    }
  };

  const handleChangeMiddleName = (text: string) => {
    setMiddleName(text);
    setSubmitError(null);
    if (fieldErrors.middleName) {
      setFieldErrors((prev) => ({ ...prev, middleName: undefined }));
    }
  };

  const handleChangeLastName = (text: string) => {
    setLastName(text);
    setSubmitError(null);
    if (fieldErrors.lastName) {
      setFieldErrors((prev) => ({ ...prev, lastName: undefined }));
    }
  };

  const handleChangePhone = (raw: string) => {
    const filtered = filterPhoneInput(raw);
    setPhoneDigits(filtered.digits);
    setSubmitError(null);

    if (filtered.rejectedNonDigit) {
      setFieldErrors((prev) => ({
        ...prev,
        phoneNumber: 'Only digits (0-9) are allowed.',
      }));
    } else if (filtered.exceededMaxLength) {
      setFieldErrors((prev) => ({
        ...prev,
        phoneNumber: 'Phone number must be exactly 10 digits.',
      }));
    } else if (fieldErrors.phoneNumber) {
      setFieldErrors((prev) => ({ ...prev, phoneNumber: undefined }));
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current || isSavingProfile) {
      return;
    }

    setSubmitError(null);

    const validation = validateOnboardingForm({
      firstName,
      middleName,
      lastName,
      phoneNumber: phoneDigits,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;

    try {
      const result = await saveOnboardingProfile({
        firstName,
        middleName,
        lastName,
        phoneNumber: phoneDigits,
      });

      if (!result.ok) {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setSubmitError(result.errorMessage);
      }
      // On success, AuthProvider commits the verified Supabase profile and
      // RootNavigator automatically transitions to Home. Never navigate blindly here.
    } finally {
      submittingRef.current = false;
    }
  };

  const isBusy = isSavingProfile;

  return (
    <KeyboardAwareScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        isCompact && styles.scrollContentCompact,
        isKeyboardVisible && styles.scrollContentKeyboardOpen,
      ]}>
      <View style={styles.inner}>
        <View style={styles.brandRow}>
          <Text style={styles.brandLabel}>BinRo PG</Text>
        </View>

        <View style={[styles.card, isCompact && styles.cardCompact]}>
          <View style={styles.headerBlock}>
            <Text style={styles.heading} accessibilityRole="header">
              {"Let's set up your profile"}
            </Text>
            <Text style={styles.subtitle}>
              Enter your details to get started with BinRo PG.
            </Text>
          </View>

          <View style={styles.form}>
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>
                  First Name <Text style={styles.requiredMark}>*</Text>
                </Text>
              </View>
              <TextInput
                ref={firstNameRef}
                value={firstName}
                onChangeText={handleChangeFirstName}
                onFocus={() => scrollInputIntoView(firstNameRef)}
                onBlur={() => clearFocusedInput(firstNameRef)}
                placeholder="Enter your first name"
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="words"
                autoComplete="given-name"
                autoCorrect={false}
                textContentType="givenName"
                maxLength={MAX_NAME_LENGTH}
                editable={!isBusy}
                returnKeyType="next"
                onSubmitEditing={() => middleNameRef.current?.focus()}
                accessibilityLabel="First Name, required"
                style={[
                  styles.input,
                  fieldErrors.firstName ? styles.inputError : null,
                  isBusy ? styles.inputDisabled : null,
                ]}
              />
              {fieldErrors.firstName ? (
                <Text style={styles.fieldErrorText} accessibilityRole="alert">
                  {fieldErrors.firstName}
                </Text>
              ) : null}
            </View>

            <View style={styles.nameSection}>
              <View style={[styles.nameRow, isCompact && styles.nameRowCompact]}>
                <View style={styles.nameFieldColumn}>
                  <Text style={styles.label}>Middle Name</Text>
                </View>
                <View style={styles.nameFieldColumn}>
                  <Text style={styles.label}>Last Name</Text>
                </View>
              </View>

              <View style={[styles.nameRow, isCompact && styles.nameRowCompact]}>
                <View style={styles.nameFieldColumn}>
                  <TextInput
                    ref={middleNameRef}
                    value={middleName}
                    onChangeText={handleChangeMiddleName}
                    onFocus={() => scrollInputIntoView(middleNameRef)}
                    onBlur={() => clearFocusedInput(middleNameRef)}
                    placeholder="Middle name"
                    placeholderTextColor={Colors.light.textMuted}
                    autoCapitalize="words"
                    autoComplete="additional-name"
                    autoCorrect={false}
                    textContentType="middleName"
                    maxLength={MAX_NAME_LENGTH}
                    editable={!isBusy}
                    returnKeyType="next"
                    onSubmitEditing={() => lastNameRef.current?.focus()}
                    accessibilityLabel="Middle Name, optional"
                    style={[
                      styles.input,
                      isCompact && styles.inputCompact,
                      fieldErrors.middleName ? styles.inputError : null,
                      isBusy ? styles.inputDisabled : null,
                    ]}
                  />
                  {fieldErrors.middleName ? (
                    <Text style={styles.fieldErrorText} accessibilityRole="alert">
                      {fieldErrors.middleName}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.nameFieldColumn}>
                  <TextInput
                    ref={lastNameRef}
                    value={lastName}
                    onChangeText={handleChangeLastName}
                    onFocus={() => scrollInputIntoView(lastNameRef)}
                    onBlur={() => clearFocusedInput(lastNameRef)}
                    placeholder="Last name"
                    placeholderTextColor={Colors.light.textMuted}
                    autoCapitalize="words"
                    autoComplete="family-name"
                    autoCorrect={false}
                    textContentType="familyName"
                    maxLength={MAX_NAME_LENGTH}
                    editable={!isBusy}
                    returnKeyType="next"
                    onSubmitEditing={() => phoneRef.current?.focus()}
                    accessibilityLabel="Last Name, optional"
                    style={[
                      styles.input,
                      isCompact && styles.inputCompact,
                      fieldErrors.lastName ? styles.inputError : null,
                      isBusy ? styles.inputDisabled : null,
                    ]}
                  />
                  {fieldErrors.lastName ? (
                    <Text style={styles.fieldErrorText} accessibilityRole="alert">
                      {fieldErrors.lastName}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.label}>
                  Phone Number <Text style={styles.requiredMark}>*</Text>
                </Text>
              </View>
              <View
                style={[
                  styles.phoneRow,
                  fieldErrors.phoneNumber ? styles.phoneRowError : null,
                  isBusy ? styles.inputDisabled : null,
                ]}>
                <View
                  style={styles.countryPrefixBox}
                  accessibilityLabel="India country code plus 91">
                  <Text style={styles.countryPrefixText}>{INDIA_COUNTRY_CODE}</Text>
                </View>
                <TextInput
                  ref={phoneRef}
                  value={phoneDigits}
                  onChangeText={handleChangePhone}
                  onFocus={() => scrollInputIntoView(phoneRef)}
                  onBlur={() => clearFocusedInput(phoneRef)}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="phone-pad"
                  inputMode="tel"
                  autoComplete="tel-national"
                  textContentType="telephoneNumber"
                  maxLength={INDIA_PHONE_DIGIT_LENGTH}
                  editable={!isBusy}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    void handleSubmit();
                  }}
                  accessibilityLabel="Phone Number, required, 10 digits"
                  style={styles.phoneInput}
                />
              </View>
              {fieldErrors.phoneNumber ? (
                <Text style={styles.fieldErrorText} accessibilityRole="alert">
                  {fieldErrors.phoneNumber}
                </Text>
              ) : null}
            </View>
          </View>

          {submitError ? (
            <View style={styles.submitErrorBanner} accessibilityRole="alert">
              <Text style={styles.submitErrorText}>{submitError}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => {
              void handleSubmit();
            }}
            disabled={isBusy}
            accessibilityRole="button"
            accessibilityLabel="Continue"
            accessibilityState={{ busy: isBusy, disabled: isBusy }}
            style={({ pressed }) => [
              styles.continueButton,
              isBusy && styles.continueButtonDisabled,
              pressed && !isBusy && styles.continueButtonPressed,
            ]}>
            {isBusy ? (
              <ActivityIndicator size="small" color={Colors.light.surface} />
            ) : null}
            <Text style={styles.continueButtonText}>
              {isBusy ? 'Saving...' : 'Continue'}
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
  },
  scrollContentCompact: {
    paddingHorizontal: 12,
    paddingVertical: Spacing.three,
  },
  scrollContentKeyboardOpen: {
    justifyContent: 'flex-start',
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
  },
  inner: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 460),
    gap: Spacing.three,
  },
  brandRow: {
    alignItems: 'center',
  },
  brandLabel: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: Colors.light.primary,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    gap: Spacing.four,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
      },
    }),
  },
  cardCompact: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: Spacing.three,
  },
  headerBlock: {
    gap: 6,
  },
  heading: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: -0.3,
    color: Colors.light.text,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
  form: {
    gap: Spacing.three,
  },
  fieldGroup: {
    gap: 6,
  },
  nameSection: {
    gap: 6,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  nameRowCompact: {
    gap: 8,
  },
  nameFieldColumn: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  requiredMark: {
    color: Colors.light.expenseText,
    fontWeight: '700',
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
  },
  inputCompact: {
    paddingHorizontal: 11,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  inputDisabled: {
    backgroundColor: Colors.light.backgroundElement,
    opacity: 0.72,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 50,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  phoneRowError: {
    borderColor: Colors.light.expense,
  },
  countryPrefixBox: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    backgroundColor: Colors.light.primaryMuted,
    borderRightWidth: 1,
    borderRightColor: Colors.light.primaryBorder,
  },
  countryPrefixText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  phoneInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.light.text,
  },
  fieldErrorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  submitErrorBanner: {
    backgroundColor: Colors.light.expenseMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  submitErrorText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  continueButton: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.four,
    paddingVertical: 14,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  continueButtonDisabled: {
    opacity: 0.72,
  },
  continueButtonPressed: {
    opacity: 0.88,
  },
  continueButtonText: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
});
