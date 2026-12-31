import { Image } from 'expo-image';
import { Check, FileText, Shield, X } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GoogleLogo } from '@/components/auth/google-logo';
import { LoginTransformationIllustration } from '@/components/auth/login-transformation-illustration';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import APP_ICON_ASSET from '../../../assets/images/icon.png';

type LegalDocKey = 'terms' | 'privacy';

const LEGAL_DOCS: Record<
  LegalDocKey,
  {
    title: string;
    description: string;
    note: string;
  }
> = {
  terms: {
    title: 'Terms and Conditions',
    description: 'Terms and Conditions content is awaiting its detailed specification in PLAN.md.',
    note: 'External Terms and Conditions URL has not been configured yet for this app.',
  },
  privacy: {
    title: 'Privacy Policy',
    description: 'Privacy Policy content is awaiting its detailed specification in PLAN.md.',
    note: 'External Privacy Policy URL has not been configured yet for this app.',
  },
};

export function LoginScreen() {
  const { signInWithGoogle, isAuthenticating, authError } = useAuth();
  const { height } = useWindowDimensions();

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocKey | null>(null);

  const isCompact = height < 720;
  const illustrationMaxHeight = Math.min(290, Math.max(190, Math.round(height * 0.34)));

  const handleToggleConsent = () => {
    setConsentAccepted((prev) => {
      const next = !prev;
      if (next) {
        setConsentError(false);
      }
      return next;
    });
  };

  const handleContinueWithGoogle = () => {
    if (!consentAccepted) {
      setConsentError(true);
      return;
    }
    setConsentError(false);
    void signInWithGoogle();
  };

  const activeDoc = activeLegalDoc ? LEGAL_DOCS[activeLegalDoc] : null;
  const showConsentValidation = consentError && !consentAccepted;

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="loginScreenBgGrad" />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          isCompact ? styles.scrollContentCompact : styles.scrollContentRegular,
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        bounces={false}>
        <View style={styles.inner}>
          {/* Top Branding */}
          <View style={[styles.brandRow, isCompact && styles.brandRowCompact]}>
            <Image
              source={APP_ICON_ASSET}
              style={styles.brandLogo}
              contentFit="cover"
              accessibilityLabel="BinRo PG logo"
            />
            <Text style={styles.brandName} accessibilityRole="header">
              BinRo <Text style={styles.brandNameAccent}>PG</Text>
            </Text>
          </View>

          {/* Hero Transformation Illustration */}
          <View style={styles.heroSection}>
            <View
              style={[styles.illustrationFrame, { maxHeight: illustrationMaxHeight }]}
              accessible
              accessibilityRole="image"
              accessibilityLabel="Illustration showing a tired property manager surrounded by paperwork transforming into a relaxed manager using BinRo PG on a smartphone">
              <LoginTransformationIllustration />
            </View>
            <Text style={styles.heroTagline}>Less paperwork. More control. More time.</Text>
          </View>

          {/* Heading & Supporting Text + Auth Controls */}
          <View style={[styles.bottomSection, isCompact && styles.bottomSectionCompact]}>
            <View style={styles.copyBlock}>
              <Text style={[styles.heading, isCompact && styles.headingCompact]}>
                Manage Your Property Smarter
              </Text>
              <Text style={styles.supportingText}>
                Everything you need to manage tenants, rent and your property, all in one place.
              </Text>
            </View>

            <View style={styles.actionsBlock}>
              <Pressable
                onPress={handleContinueWithGoogle}
                disabled={isAuthenticating}
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
                accessibilityState={{ busy: isAuthenticating, disabled: isAuthenticating }}
                style={({ pressed }) => [
                  styles.googleButton,
                  isAuthenticating && styles.googleButtonDisabled,
                  pressed && !isAuthenticating && styles.googleButtonPressed,
                ]}>
                {isAuthenticating ? (
                  <ActivityIndicator size="small" color={Colors.light.primary} />
                ) : (
                  <GoogleLogo size={20} />
                )}
                <Text style={styles.googleButtonText}>Continue with Google</Text>
              </Pressable>

              {/* Mandatory Consent Checkbox */}
              <View style={styles.consentContainer}>
                <View style={styles.consentRow}>
                  <Pressable
                    onPress={handleToggleConsent}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 6 }}
                    accessibilityRole="checkbox"
                    accessibilityLabel="I agree to the Terms and Privacy Policy"
                    accessibilityState={{ checked: consentAccepted }}
                    style={[
                      styles.checkbox,
                      consentAccepted && styles.checkboxChecked,
                      showConsentValidation && styles.checkboxError,
                    ]}>
                    {consentAccepted ? (
                      <Check size={12} color={Colors.light.surface} strokeWidth={3} />
                    ) : null}
                  </Pressable>

                  <Text style={styles.consentText}>
                    By continuing, you agree to our{' '}
                    <Text
                      onPress={() => setActiveLegalDoc('terms')}
                      accessibilityRole="link"
                      style={styles.legalLink}>
                      Terms
                    </Text>{' '}
                    and{' '}
                    <Text
                      onPress={() => setActiveLegalDoc('privacy')}
                      accessibilityRole="link"
                      style={styles.legalLink}>
                      Privacy Policy
                    </Text>
                    .
                  </Text>
                </View>

                {showConsentValidation ? (
                  <Text
                    style={styles.validationError}
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite">
                    Please accept the Terms and Privacy Policy to continue.
                  </Text>
                ) : null}
              </View>

              {authError ? (
                <Text
                  style={styles.authErrorText}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite">
                  {authError}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      </ScrollView>

      {/* In-screen Legal Notice Modal (matches placeholder screens; no auth bypass) */}
      <Modal
        visible={activeDoc !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setActiveLegalDoc(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalScrimPress}
            onPress={() => setActiveLegalDoc(null)}
            accessibilityLabel="Close legal notice"
          />
          {activeDoc ? (
            <View style={styles.modalCard} accessibilityRole="alert">
              <View style={styles.modalHeader}>
                <View style={styles.modalIconWrap}>
                  {activeLegalDoc === 'terms' ? (
                    <FileText size={20} color={Colors.light.primary} strokeWidth={2} />
                  ) : (
                    <Shield size={20} color={Colors.light.primary} strokeWidth={2} />
                  )}
                </View>
                <Text style={styles.modalTitle}>{activeDoc.title}</Text>
                <Pressable
                  onPress={() => setActiveLegalDoc(null)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={({ pressed }) => [
                    styles.modalCloseIcon,
                    pressed && styles.modalCloseIconPressed,
                  ]}>
                  <X size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                </Pressable>
              </View>

              <Text style={styles.modalBody}>{activeDoc.description}</Text>
              <Text style={styles.modalNote}>{activeDoc.note}</Text>

              <Pressable
                onPress={() => setActiveLegalDoc(null)}
                accessibilityRole="button"
                accessibilityLabel="Close legal document"
                style={({ pressed }) => [
                  styles.modalButton,
                  pressed && styles.modalButtonPressed,
                ]}>
                <Text style={styles.modalButtonText}>Close</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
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
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  scrollContentRegular: {
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
  },
  scrollContentCompact: {
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
  },
  inner: {
    flex: 1,
    width: '100%',
    maxWidth: 420,
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingTop: Spacing.one,
  },
  brandRowCompact: {
    paddingTop: 0,
  },
  brandLogo: {
    width: 34,
    height: 34,
    borderRadius: 9,
  },
  brandName: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: Colors.light.text,
  },
  brandNameAccent: {
    color: Colors.light.primary,
  },
  heroSection: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    marginVertical: Spacing.one,
  },
  illustrationFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: Radius.xl,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTagline: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 0.1,
    color: Colors.light.primaryAccent,
    textAlign: 'center',
  },
  bottomSection: {
    gap: Spacing.four,
    paddingBottom: Spacing.two,
  },
  bottomSectionCompact: {
    gap: Spacing.three,
    paddingBottom: Spacing.one,
  },
  copyBlock: {
    gap: Spacing.two,
    alignItems: 'center',
    paddingHorizontal: Spacing.one,
  },
  heading: {
    fontSize: 27,
    lineHeight: 33,
    fontWeight: '700',
    letterSpacing: -0.45,
    color: Colors.light.text,
    textAlign: 'center',
  },
  headingCompact: {
    fontSize: 24,
    lineHeight: 30,
  },
  supportingText: {
    fontSize: 14.5,
    lineHeight: 21,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  actionsBlock: {
    width: '100%',
    gap: 14,
  },
  googleButton: {
    width: '100%',
    minHeight: 54,
    paddingHorizontal: Spacing.four,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: '#DADCE0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 4,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.06)',
        cursor: 'pointer',
      },
    }),
  },
  googleButtonDisabled: {
    opacity: 0.72,
  },
  googleButtonPressed: {
    backgroundColor: '#F8F9FA',
  },
  googleButtonText: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
    color: '#1F1F1F',
  },
  consentContainer: {
    gap: 6,
    paddingHorizontal: 2,
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkbox: {
    width: 18,
    height: 18,
    marginTop: 1,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  checkboxError: {
    borderColor: Colors.light.expense,
    backgroundColor: Colors.light.expenseMuted,
  },
  consentText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17.5,
    color: Colors.light.textMuted,
  },
  legalLink: {
    color: Colors.light.primary,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  validationError: {
    fontSize: 12,
    lineHeight: 16.5,
    fontWeight: '500',
    color: Colors.light.expenseText,
    paddingLeft: 28,
  },
  authErrorText: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.expenseText,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalScrimPress: {
    ...StyleSheet.absoluteFillObject,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.modal,
    padding: Spacing.four,
    gap: Spacing.three,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.14,
        shadowRadius: 20,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalIconWrap: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    flex: 1,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  modalCloseIcon: {
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseIconPressed: {
    backgroundColor: Colors.light.background,
  },
  modalBody: {
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.light.text,
  },
  modalNote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.light.textMuted,
    backgroundColor: Colors.light.background,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  modalButton: {
    width: '100%',
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonPressed: {
    backgroundColor: Colors.light.primaryAccent,
  },
  modalButtonText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
});
