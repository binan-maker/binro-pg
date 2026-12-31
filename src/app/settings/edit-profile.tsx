import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Camera, CheckCircle2, ChevronDown, Lock, Trash2, User } from 'lucide-react-native';
import { useMemo, useState } from 'react';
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

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { ProfileOptionSheet } from '@/components/settings/profile-option-sheet';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import { getAllIndianStates } from '@/lib/locations';
import { validateEditProfileInput } from '@/lib/profile-settings-core';
import { GENDER_OPTIONS, PROFESSION_OPTIONS, getOptionLabel } from '@/lib/support-constants';
import {
  deleteTenantAvatar,
  resolveTenantAvatarUri,
  saveTenantAvatar,
} from '@/lib/tenant-image-storage';
import type { GenderOption, ProfessionOption, SelectOption } from '@/types/profile-support';

type OpenSheet = null | 'gender' | 'profession' | 'state';

export default function EditProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    ownerId,
    authEmail,
    overrides,
    effectiveFullName,
    effectiveAvatarRef,
    effectivePersonalPhone,
    saveProfileOverrides,
  } = useOwnerProfileSettings();

  const [avatarRef, setAvatarRef] = useState<string | null>(effectiveAvatarRef);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [fullName, setFullName] = useState(effectiveFullName);
  const [gender, setGender] = useState<GenderOption | null>(overrides?.gender ?? null);
  const [profession, setProfession] = useState<ProfessionOption | null>(
    overrides?.profession ?? null
  );
  const [contactPhone, setContactPhone] = useState(effectivePersonalPhone);
  const [pincode, setPincode] = useState(overrides?.pincode ?? '');
  const [stateCode, setStateCode] = useState<string | null>(overrides?.stateCode ?? null);
  const [stateName, setStateName] = useState<string | null>(overrides?.stateName ?? null);

  const [openSheet, setOpenSheet] = useState<OpenSheet>(null);
  const [errors, setErrors] = useState<{
    fullName?: string;
    contactPhone?: string;
    pincode?: string;
  }>({});
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const stateOptions: readonly SelectOption<string>[] = useMemo(
    () =>
      getAllIndianStates().map((state) => ({
        value: state.code,
        label: state.name,
        description: state.type === 'UT' ? 'Union Territory' : 'State',
      })),
    []
  );

  const resolvedAvatarUri = avatarRemoved ? undefined : resolveTenantAvatarUri(avatarRef);

  const handleChangePhoto = async () => {
    if (isPickingPhoto) return;
    setPhotoMessage(null);
    setSaveFeedback(null);
    setIsPickingPhoto(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPhotoMessage('Photo library permission is required to choose a profile photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.[0]?.uri) {
        return;
      }

      const pickedUri = result.assets[0].uri;
      const savedPath = await saveTenantAvatar(`owner-${ownerId ?? 'local'}`, pickedUri);
      setAvatarRef(savedPath || pickedUri);
      setAvatarRemoved(false);
    } catch {
      setPhotoMessage('Could not update photo right now. Please try again.');
    } finally {
      setIsPickingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setPhotoMessage(null);
    setAvatarRef(null);
    setAvatarRemoved(true);
  };

  const handleSave = () => {
    if (isSaving) return;
    setSaveFeedback(null);

    const validation = validateEditProfileInput({
      fullName,
      contactPhone,
      pincode,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setIsSaving(true);

    const previousAvatar = overrides?.avatarRef;
    const saved = saveProfileOverrides({
      avatarRef: avatarRemoved ? null : avatarRef,
      fullName: fullName.trim(),
      gender,
      profession,
      contactPhone: contactPhone.replace(/[^0-9]/g, '').slice(0, 10),
      pincode: pincode.replace(/[^0-9]/g, '').slice(0, 6),
      stateCode,
      stateName,
    });

    setIsSaving(false);

    if (saved) {
      if (previousAvatar && previousAvatar !== (avatarRemoved ? null : avatarRef)) {
        deleteTenantAvatar(previousAvatar);
      }
      setSaveFeedback({
        type: 'success',
        message: 'Profile updated and saved locally for this account.',
      });
    } else {
      setSaveFeedback({
        type: 'error',
        message: 'Unable to save profile changes. Please try again.',
      });
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="editProfileBgGrad" fadeHeight={200} />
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
            <FinanceFormScreenHeader
              title="Edit Profile"
              onBack={() => router.back()}
            />

            <View style={styles.avatarSection}>
              <Pressable
                onPress={() => {
                  void handleChangePhoto();
                }}
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
                style={({ pressed }) => [styles.avatarWrap, pressed && styles.pressed]}>
                {resolvedAvatarUri ? (
                  <Image
                    source={{ uri: resolvedAvatarUri }}
                    contentFit="cover"
                    style={styles.avatarImg}
                  />
                ) : (
                  <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
                )}
                <View style={styles.cameraBadge}>
                  <Camera size={15} color={Colors.light.surface} strokeWidth={2.2} />
                </View>
              </Pressable>

              <View style={styles.photoActionsRow}>
                <Pressable
                  onPress={() => {
                    void handleChangePhoto();
                  }}
                  disabled={isPickingPhoto}
                  accessibilityRole="button"
                  accessibilityLabel="Change photo">
                  <Text style={styles.changePhotoText}>
                    {isPickingPhoto ? 'Opening gallery...' : 'Change photo'}
                  </Text>
                </Pressable>

                {resolvedAvatarUri ? (
                  <Pressable
                    onPress={handleRemovePhoto}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    style={styles.removePhotoBtn}>
                    <Trash2 size={13} color={Colors.light.expenseText} strokeWidth={2} />
                    <Text style={styles.removePhotoText}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>

              {photoMessage ? <Text style={styles.fieldError}>{photoMessage}</Text> : null}
            </View>

            <View style={styles.formStack}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  value={fullName}
                  onChangeText={(text) => {
                    setFullName(text);
                    if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
                  }}
                  placeholder="Enter your full name"
                  placeholderTextColor={Colors.light.textDisabled}
                  style={[styles.input, errors.fullName && styles.inputError]}
                  autoCapitalize="words"
                />
                {errors.fullName ? <Text style={styles.fieldError}>{errors.fullName}</Text> : null}
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.halfCol}>
                  <Text style={styles.label}>Gender</Text>
                  <Pressable
                    onPress={() => setOpenSheet('gender')}
                    accessibilityRole="button"
                    accessibilityLabel="Select gender"
                    style={({ pressed }) => [styles.selectInput, pressed && styles.pressed]}>
                    <Text style={[styles.selectText, !gender && styles.placeholderText]} numberOfLines={1}>
                      {getOptionLabel(GENDER_OPTIONS, gender, 'Select')}
                    </Text>
                    <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                  </Pressable>
                </View>

                <View style={styles.halfCol}>
                  <Text style={styles.label}>Profession</Text>
                  <Pressable
                    onPress={() => setOpenSheet('profession')}
                    accessibilityRole="button"
                    accessibilityLabel="Select profession"
                    style={({ pressed }) => [styles.selectInput, pressed && styles.pressed]}>
                    <Text
                      style={[styles.selectText, !profession && styles.placeholderText]}
                      numberOfLines={1}>
                      {getOptionLabel(PROFESSION_OPTIONS, profession, 'Select')}
                    </Text>
                    <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Personal Contact Number</Text>
                <View style={[styles.phoneWrap, errors.contactPhone && styles.inputError]}>
                  <Text style={styles.phonePrefix}>+91</Text>
                  <View style={styles.phoneDivider} />
                  <TextInput
                    value={contactPhone}
                    onChangeText={(text) => {
                      const digits = text.replace(/[^0-9]/g, '').slice(0, 10);
                      setContactPhone(digits);
                      if (errors.contactPhone) {
                        setErrors((prev) => ({ ...prev, contactPhone: undefined }));
                      }
                    }}
                    placeholder="Enter 10-digit mobile number"
                    placeholderTextColor={Colors.light.textDisabled}
                    keyboardType="number-pad"
                    maxLength={10}
                    style={styles.phoneInput}
                  />
                </View>
                <Text style={styles.helperText}>
                  Your personal contact number saved locally for your profile.
                </Text>
                {errors.contactPhone ? (
                  <Text style={styles.fieldError}>{errors.contactPhone}</Text>
                ) : null}
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email</Text>
                <View style={styles.readOnlyInput}>
                  <Text style={styles.readOnlyText} numberOfLines={1}>
                    {authEmail || 'Not linked'}
                  </Text>
                  <Lock size={15} color={Colors.light.textMuted} strokeWidth={2} />
                </View>
                <Text style={styles.helperText}>
                  Linked to your Google sign-in account and cannot be changed here.
                </Text>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.halfCol}>
                  <Text style={styles.label}>Pincode</Text>
                  <TextInput
                    value={pincode}
                    onChangeText={(text) => {
                      const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
                      setPincode(digits);
                      if (errors.pincode) setErrors((prev) => ({ ...prev, pincode: undefined }));
                    }}
                    placeholder="6-digit pincode"
                    placeholderTextColor={Colors.light.textDisabled}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={[styles.input, errors.pincode && styles.inputError]}
                  />
                  {errors.pincode ? <Text style={styles.fieldError}>{errors.pincode}</Text> : null}
                </View>

                <View style={styles.halfCol}>
                  <Text style={styles.label}>State</Text>
                  <Pressable
                    onPress={() => setOpenSheet('state')}
                    accessibilityRole="button"
                    accessibilityLabel="Select state"
                    style={({ pressed }) => [styles.selectInput, pressed && styles.pressed]}>
                    <Text
                      style={[styles.selectText, !stateName && styles.placeholderText]}
                      numberOfLines={1}>
                      {stateName || 'Select'}
                    </Text>
                    <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                  </Pressable>
                </View>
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
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel="Update Profile"
              style={({ pressed }) => [
                styles.primaryBtn,
                isSaving && styles.btnDisabled,
                pressed && !isSaving && styles.pressed,
              ]}>
              <Text style={styles.primaryBtnText}>
                {isSaving ? 'Updating...' : 'Update Profile'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ProfileOptionSheet
        visible={openSheet === 'gender'}
        title="Select Gender"
        options={GENDER_OPTIONS}
        selectedValue={gender}
        onSelect={(val) => setGender(val)}
        onClose={() => setOpenSheet(null)}
      />

      <ProfileOptionSheet
        visible={openSheet === 'profession'}
        title="Select Profession"
        options={PROFESSION_OPTIONS}
        selectedValue={profession}
        onSelect={(val) => setProfession(val)}
        onClose={() => setOpenSheet(null)}
      />

      <ProfileOptionSheet
        visible={openSheet === 'state'}
        title="Select State"
        options={stateOptions}
        selectedValue={stateCode}
        searchable
        searchPlaceholder="Search Indian state or UT..."
        onSelect={(code) => {
          const matched = stateOptions.find((opt) => opt.value === code);
          setStateCode(code);
          setStateName(matched?.label ?? null);
        }}
        onClose={() => setOpenSheet(null)}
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
    gap: Spacing.two,
  },
  avatarSection: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 10,
  },
  avatarWrap: {
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 2,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 52,
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.primary,
    borderWidth: 2.5,
    borderColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  changePhotoText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  removePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  removePhotoText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.expenseText,
  },
  formStack: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 12,
  },
  halfCol: {
    flex: 1,
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  input: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.light.text,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  selectInput: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textDisabled,
  },
  phoneWrap: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  phonePrefix: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  phoneDivider: {
    width: 1,
    height: 22,
    backgroundColor: Colors.light.border,
  },
  phoneInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  readOnlyInput: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  readOnlyText: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.textSecondary,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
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
  btnDisabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.72,
  },
});
