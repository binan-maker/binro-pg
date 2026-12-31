import { useRouter } from 'expo-router';
import { CheckCircle2, ChevronDown, ChevronLeft } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { ProfileOptionSheet } from '@/components/settings/profile-option-sheet';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import { DEFAULT_BUSINESS_SCOPE_KEY, validateBusinessProfileInput } from '@/lib/profile-settings-core';
import { BUSINESS_TYPE_OPTIONS, getOptionLabel } from '@/lib/support-constants';
import { ALL_PROPERTIES_ID } from '@/types/home';
import type { BusinessTypeOption } from '@/types/profile-support';

export default function BusinessProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { properties, selectedPropertyId, selectProperty } = usePropertySelection();
  const { effectiveFullName, getBusinessProfile, saveBusinessProfile } =
    useOwnerProfileSettings();

  const initialPropertyId =
    selectedPropertyId !== ALL_PROPERTIES_ID
      ? selectedPropertyId
      : (properties[0]?.id ?? DEFAULT_BUSINESS_SCOPE_KEY);

  const [activePropertyId, setActivePropertyId] = useState<string>(initialPropertyId);
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);

  const [businessType, setBusinessType] = useState<BusinessTypeOption | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState(effectiveFullName);
  const [errors, setErrors] = useState<{
    businessType?: string;
    businessName?: string;
    ownerName?: string;
  }>({});
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const activeProperty = properties.find((prop) => prop.id === activePropertyId) ?? null;

  useEffect(() => {
    const existing = getBusinessProfile(activePropertyId);
    setBusinessType(existing?.businessType ?? null);
    setBusinessName(existing?.businessName ?? activeProperty?.name ?? '');
    setOwnerName(existing?.ownerName ?? effectiveFullName);
    setErrors({});
    setSaveFeedback(null);
  }, [activePropertyId, activeProperty?.name, effectiveFullName, getBusinessProfile]);

  const handleSelectProperty = (nextPropertyId: string) => {
    if (nextPropertyId === ALL_PROPERTIES_ID) {
      const fallbackId = properties[0]?.id ?? DEFAULT_BUSINESS_SCOPE_KEY;
      setActivePropertyId(fallbackId);
      return;
    }
    setActivePropertyId(nextPropertyId);
    selectProperty(nextPropertyId);
  };

  const handleSave = () => {
    setSaveFeedback(null);
    const validation = validateBusinessProfileInput({
      businessType,
      businessName,
      ownerName,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    const ok = saveBusinessProfile(activePropertyId, {
      businessType,
      businessName: businessName.trim(),
      ownerName: ownerName.trim(),
    });

    if (ok) {
      setSaveFeedback({
        type: 'success',
        message: activeProperty
          ? `Business profile saved for ${activeProperty.name}.`
          : 'Business profile saved for your workspace.',
      });
    } else {
      setSaveFeedback({
        type: 'error',
        message: 'Could not save business profile. Please try again.',
      });
    }
  };

  const selectorLabel = activeProperty?.name ?? 'Default Workspace';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="businessProfileBgGrad" fadeHeight={220} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 112 + Math.max(insets.bottom, 12) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            <View style={styles.header}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <ChevronLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>

              <Text style={styles.headerTitle} numberOfLines={1}>
                Business Profile
              </Text>

              <Pressable
                onPress={() => setPropertySheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Selected property: ${selectorLabel}. Tap to change.`}
                style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
                <Text style={styles.propertyPillText} numberOfLines={1}>
                  {selectorLabel}
                </Text>
                <ChevronDown size={15} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
            </View>

            <View style={styles.formStack}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Business Type</Text>
                <Pressable
                  onPress={() => {
                    setTypeSheetOpen(true);
                    if (errors.businessType) {
                      setErrors((prev) => ({ ...prev, businessType: undefined }));
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Select your business type"
                  style={({ pressed }) => [
                    styles.selectInput,
                    errors.businessType && styles.inputError,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[styles.selectText, !businessType && styles.placeholderText]}
                    numberOfLines={1}>
                    {getOptionLabel(
                      BUSINESS_TYPE_OPTIONS,
                      businessType,
                      'Select Your Business Type'
                    )}
                  </Text>
                  <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                </Pressable>
                {errors.businessType ? (
                  <Text style={styles.fieldError}>{errors.businessType}</Text>
                ) : null}
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Business Name</Text>
                <TextInput
                  value={businessName}
                  onChangeText={(text) => {
                    setBusinessName(text);
                    if (errors.businessName) {
                      setErrors((prev) => ({ ...prev, businessName: undefined }));
                    }
                  }}
                  placeholder="Enter Your Business Name"
                  placeholderTextColor={Colors.light.textDisabled}
                  style={[styles.input, errors.businessName && styles.inputError]}
                />
                {errors.businessName ? (
                  <Text style={styles.fieldError}>{errors.businessName}</Text>
                ) : null}
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Owner Name</Text>
                <TextInput
                  value={ownerName}
                  onChangeText={(text) => {
                    setOwnerName(text);
                    if (errors.ownerName) {
                      setErrors((prev) => ({ ...prev, ownerName: undefined }));
                    }
                  }}
                  placeholder="Enter Owner Name"
                  placeholderTextColor={Colors.light.textDisabled}
                  style={[styles.input, errors.ownerName && styles.inputError]}
                  autoCapitalize="words"
                />
                {errors.ownerName ? (
                  <Text style={styles.fieldError}>{errors.ownerName}</Text>
                ) : null}
              </View>

              {saveFeedback ? (
                <View
                  style={[
                    styles.feedbackBanner,
                    saveFeedback.type === 'success'
                      ? styles.feedbackSuccess
                      : styles.feedbackError,
                  ]}>
                  {saveFeedback.type === 'success' ? (
                    <CheckCircle2 size={17} color={Colors.light.successText} strokeWidth={2.2} />
                  ) : null}
                  <Text
                    style={[
                      styles.feedbackText,
                      saveFeedback.type === 'success'
                        ? styles.feedbackTextSuccess
                        : styles.feedbackTextError,
                    ]}>
                    {saveFeedback.message}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={handleSave}
              accessibilityRole="button"
              accessibilityLabel="Save Business Profile"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Text style={styles.primaryBtnText}>Save Business Profile</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ProfileOptionSheet
        visible={typeSheetOpen}
        title="Business Type"
        options={BUSINESS_TYPE_OPTIONS}
        selectedValue={businessType}
        onSelect={(val) => setBusinessType(val)}
        onClose={() => setTypeSheetOpen(false)}
      />

      <PropertySelectionSheet
        visible={propertySheetOpen}
        properties={properties}
        selectedPropertyId={activeProperty?.id ?? ALL_PROPERTIES_ID}
        onClose={() => setPropertySheetOpen(false)}
        onSelect={handleSelectProperty}
        onAddNewProperty={() => router.push('/property/add-property')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: Spacing.two,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 156,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  propertyPillText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  formStack: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.light.text,
  },
  selectInput: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textDisabled,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  fieldError: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: Colors.light.successMuted,
    borderColor: Colors.light.successBorder,
  },
  feedbackError: {
    backgroundColor: Colors.light.expenseMuted,
    borderColor: Colors.light.expenseBorder,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  feedbackTextSuccess: {
    color: Colors.light.successText,
  },
  feedbackTextError: {
    color: Colors.light.expenseText,
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
