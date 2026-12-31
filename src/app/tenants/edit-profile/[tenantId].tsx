import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Camera, ChevronDown, User } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import {
  TenantOptionSheet,
  TenantStateSheet,
  type SimpleOption,
} from '@/components/tenants/tenant-picker-sheets';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
  type FocusableInputRef,
} from '@/components/ui/keyboard-aware-form';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { getIndianStateByCode, type LocationState } from '@/lib/locations';
import {
  MAX_CUSTOM_PROFESSION_LENGTH,
  MAX_PERMANENT_ADDRESS_LENGTH,
  MAX_TENANT_NAME_LENGTH,
  PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  TENANT_GENDER_OPTIONS,
  sanitizeDigits,
} from '@/lib/tenant-form';
import { deleteTenantAvatar, saveTenantAvatar } from '@/lib/tenant-image-storage';
import type { TenantGender } from '@/types/home';
import {
  extractIndianPhoneInputDigits,
  validateEditTenantProfileInput,
  type EditTenantProfileField,
  type EditTenantProfileFormErrors,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

const GENDER_OPTIONS: readonly SimpleOption[] = TENANT_GENDER_OPTIONS.map((option) => ({
  value: option,
  label: option,
}));

function FocusTrackedInput({
  inputRef,
  onFocus,
  onBlur,
  ...rest
}: React.ComponentProps<typeof TextInput> & { inputRef: FocusableInputRef }) {
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  return (
    <TextInput
      ref={inputRef}
      onFocus={(event) => {
        scrollInputIntoView(inputRef);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        clearFocusedInput(inputRef);
        onBlur?.(event);
      }}
      {...rest}
    />
  );
}

export default function EditTenantProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tenantId?: string }>();
  const tenantId = typeof params.tenantId === 'string' ? params.tenantId : '';

  const { isDemoMode, tenants, updateTenant } = usePropertySelection();

  const tenant = useMemo(() => {
    if (!tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(tenantId)) return null;
    return tenants.find((item) => item.id === tenantId) ?? null;
  }, [isDemoMode, tenantId, tenants]);

  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<TenantGender | ''>('');
  const [profession, setProfession] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [pincode, setPincode] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [stateName, setStateName] = useState('');
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);

  const [errors, setErrors] = useState<EditTenantProfileFormErrors>({});
  const [genderSheetOpen, setGenderSheetOpen] = useState(false);
  const [stateSheetOpen, setStateSheetOpen] = useState(false);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const initializedTenantIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const pickingPhotoRef = useRef(false);

  const fullNameRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const professionRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const phoneRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const addressRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pincodeRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!tenant) return;
    if (initializedTenantIdRef.current === tenant.id) return;
    initializedTenantIdRef.current = tenant.id;

    const matchedState = tenant.stateCode ? getIndianStateByCode(tenant.stateCode) : null;
    setFullName(tenant.name ?? '');
    setGender(tenant.gender ?? '');
    setProfession(tenant.profession ?? '');
    setPhoneNumber(extractIndianPhoneInputDigits(tenant));
    setEmail(tenant.email ?? '');
    setPermanentAddress(tenant.permanentAddress ?? '');
    setPincode(sanitizeDigits(tenant.pincode ?? '', PINCODE_DIGIT_LENGTH));
    setStateCode(matchedState?.code ?? tenant.stateCode ?? '');
    setStateName(matchedState?.name ?? tenant.state ?? '');
    setAvatarUri(tenant.avatarUri);
    setErrors({});
  }, [tenant]);

  const clearFieldError = useCallback((field: EditTenantProfileField) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const handlePickProfilePhoto = useCallback(async () => {
    if (pickingPhotoRef.current || isSaving) return;
    pickingPhotoRef.current = true;
    setIsPickingPhoto(true);
    Keyboard.dismiss();

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: 'Photo Permission Needed',
          message:
            'Allow access to your photos in device settings to select a profile picture for this tenant.',
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        allowsMultipleSelection: false,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setAvatarUri(result.assets[0].uri);
      }
    } catch {
      setNotice({
        title: 'Photo Picker Unavailable',
        message: 'Could not open the image gallery on this device. Please try again.',
      });
    } finally {
      pickingPhotoRef.current = false;
      setIsPickingPhoto(false);
    }
  }, [isSaving]);

  const handleSelectState = useCallback(
    (selected: LocationState) => {
      setStateCode(selected.code);
      setStateName(selected.name);
      clearFieldError('stateCode');
    },
    [clearFieldError]
  );

  const handleSave = useCallback(async () => {
    if (!tenant || savingRef.current) return;
    Keyboard.dismiss();

    const validation = validateEditTenantProfileInput({
      fullName,
      gender,
      profession,
      phoneNumber,
      email,
      permanentAddress,
      pincode,
      stateCode,
      stateName,
      avatarUri,
      phoneCountryCode: tenant.phoneCountryCode ?? '+91',
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      const refMap: Partial<Record<EditTenantProfileField, FocusableInputRef>> = {
        fullName: fullNameRef,
        profession: professionRef,
        phoneNumber: phoneRef,
        email: emailRef,
        permanentAddress: addressRef,
        pincode: pincodeRef,
      };
      refMap[validation.firstInvalidField]?.current?.focus();
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setErrors({});

    let newlySavedAvatarPath: string | undefined;
    try {
      let persistedAvatarUri = validation.patch.avatarUri;
      if (persistedAvatarUri && persistedAvatarUri !== tenant.avatarUri) {
        persistedAvatarUri = await saveTenantAvatar(tenant.id, persistedAvatarUri);
        if (persistedAvatarUri !== tenant.avatarUri) {
          newlySavedAvatarPath = persistedAvatarUri;
        }
      }

      const result = updateTenant(tenant.id, {
        ...validation.patch,
        avatarUri: persistedAvatarUri,
      });
      if (!result.ok) {
        if (newlySavedAvatarPath) {
          deleteTenantAvatar(newlySavedAvatarPath);
        }
        setNotice({
          title: 'Could Not Save Profile',
          message: result.message || 'Unable to update tenant profile. Please try again.',
        });
        savingRef.current = false;
        setIsSaving(false);
        return;
      }

      router.back();
    } catch {
      if (newlySavedAvatarPath) {
        deleteTenantAvatar(newlySavedAvatarPath);
      }
      setNotice({
        title: 'Could Not Save Profile',
        message: 'An unexpected error occurred while saving your changes. Please try again.',
      });
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [
    avatarUri,
    email,
    fullName,
    gender,
    permanentAddress,
    phoneNumber,
    pincode,
    profession,
    router,
    stateCode,
    stateName,
    tenant,
    updateTenant,
  ]);

  if (!tenant) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="editTenantProfileEmptyBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Edit Tenant Profile
            </Text>
          </View>
        </View>
        <View style={styles.missingBody}>
          <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Tenant not found</Text>
          <Text style={styles.missingText}>
            This tenant may have been deleted, checked out, or is unavailable in the current workspace.
          </Text>
          <Pressable
            onPress={() => router.replace('/(tabs)/tenants')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.missingBackBtn, pressed && styles.pressed]}>
            <Text style={styles.missingBackBtnText}>Back to Tenants</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const displayedState = stateName || (stateCode ? getIndianStateByCode(stateCode)?.name : '') || '';
  const bottomBarPadding = Math.max(insets.bottom, 12);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="editTenantProfileBgGrad" />
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back to Tenant Profile"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.1} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Edit Tenant Profile
          </Text>
        </View>
      </View>

      <KeyboardAwareForm bottomSafeAreaInset={0} keyboardVerticalOffset={0}>
        <KeyboardAwareScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.formInner}>
            {/* Profile Photo Upload */}
            <View style={styles.photoSection}>
              <Pressable
                onPress={handlePickProfilePhoto}
                disabled={isPickingPhoto || isSaving}
                accessibilityRole="button"
                accessibilityLabel={
                  avatarUri ? 'Change tenant profile photo' : 'Upload tenant profile photo'
                }
                style={({ pressed }) => [
                  styles.avatarButton,
                  (pressed || isPickingPhoto) && styles.avatarPressed,
                ]}>
                <View style={styles.avatarRing}>
                  <TenantAvatar
                    name={fullName.trim() || tenant.name}
                    avatarUri={avatarUri}
                    size={97}
                    accessibilityLabel={`${fullName || tenant.name} profile photo`}
                  />
                </View>

                <View style={styles.cameraBadge}>
                  {isPickingPhoto ? (
                    <ActivityIndicator size="small" color={Colors.light.surface} />
                  ) : (
                    <Camera size={15} color={Colors.light.surface} strokeWidth={2.1} />
                  )}
                </View>
              </Pressable>

              <Pressable
                onPress={handlePickProfilePhoto}
                disabled={isPickingPhoto || isSaving}
                hitSlop={8}
                accessibilityRole="button"
                style={({ pressed }) => [pressed && styles.pressed]}>
                <Text style={styles.photoHelperText}>
                  {avatarUri ? 'Change Profile Photo' : 'Add Profile Photo'}
                </Text>
              </Pressable>
            </View>

            {/* Form Fields */}
            <View style={styles.fieldsWrap}>
              {/* A. Full Name (Required) */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>
                  Full Name <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <FocusTrackedInput
                  inputRef={fullNameRef}
                  value={fullName}
                  onChangeText={(text) => {
                    setFullName(text);
                    clearFieldError('fullName');
                  }}
                  placeholder="Enter full name"
                  placeholderTextColor={Colors.light.textMuted}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={MAX_TENANT_NAME_LENGTH}
                  returnKeyType="next"
                  onSubmitEditing={() => professionRef.current?.focus()}
                  accessibilityLabel="Full Name"
                  style={[styles.input, errors.fullName && styles.inputError]}
                />
                {errors.fullName ? (
                  <Text style={styles.errorText}>{errors.fullName}</Text>
                ) : null}
              </View>

              {/* B. Gender | Profession */}
              <View style={styles.rowFields}>
                <View style={styles.halfField}>
                  <Text style={styles.label}>Gender</Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setGenderSheetOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Select Gender"
                    style={({ pressed }) => [
                      styles.selectInput,
                      errors.gender && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectValue,
                        !gender && styles.selectPlaceholder,
                      ]}
                      numberOfLines={1}>
                      {gender || 'Select'}
                    </Text>
                    <ChevronDown
                      size={17}
                      color={Colors.light.textSecondary}
                      strokeWidth={2}
                    />
                  </Pressable>
                  {errors.gender ? (
                    <Text style={styles.errorText}>{errors.gender}</Text>
                  ) : null}
                </View>

                <View style={styles.halfField}>
                  <Text style={styles.label}>Profession</Text>
                  <FocusTrackedInput
                    inputRef={professionRef}
                    value={profession}
                    onChangeText={(text) => {
                      setProfession(text);
                      clearFieldError('profession');
                    }}
                    placeholder="e.g. Student"
                    placeholderTextColor={Colors.light.textMuted}
                    autoCapitalize="words"
                    maxLength={MAX_CUSTOM_PROFESSION_LENGTH}
                    returnKeyType="next"
                    onSubmitEditing={() => phoneRef.current?.focus()}
                    accessibilityLabel="Profession"
                    style={[styles.input, errors.profession && styles.inputError]}
                  />
                  {errors.profession ? (
                    <Text style={styles.errorText}>{errors.profession}</Text>
                  ) : null}
                </View>
              </View>

              {/* C. Phone Number */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Phone Number</Text>
                <View
                  style={[
                    styles.phoneInputWrap,
                    errors.phoneNumber && styles.inputError,
                  ]}>
                  <Text style={styles.phonePrefix}>
                    {tenant.phoneCountryCode?.trim() || '+91'}
                  </Text>
                  <View style={styles.phoneDivider} />
                  <FocusTrackedInput
                    inputRef={phoneRef}
                    value={phoneNumber}
                    onChangeText={(text) => {
                      setPhoneNumber(sanitizeDigits(text, PHONE_DIGIT_LENGTH));
                      clearFieldError('phoneNumber');
                    }}
                    placeholder="10-digit mobile number"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="number-pad"
                    maxLength={PHONE_DIGIT_LENGTH}
                    returnKeyType="next"
                    onSubmitEditing={() => emailRef.current?.focus()}
                    accessibilityLabel="Phone Number"
                    style={styles.phoneInput}
                  />
                </View>
                {errors.phoneNumber ? (
                  <Text style={styles.errorText}>{errors.phoneNumber}</Text>
                ) : null}
              </View>

              {/* D. Email Address */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Email Address</Text>
                <FocusTrackedInput
                  inputRef={emailRef}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    clearFieldError('email');
                  }}
                  placeholder="tenant@example.com"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  onSubmitEditing={() => addressRef.current?.focus()}
                  accessibilityLabel="Email Address"
                  style={[styles.input, errors.email && styles.inputError]}
                />
                {errors.email ? (
                  <Text style={styles.errorText}>{errors.email}</Text>
                ) : null}
              </View>

              {/* E. Permanent Address */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Permanent Address</Text>
                <FocusTrackedInput
                  inputRef={addressRef}
                  value={permanentAddress}
                  onChangeText={(text) => {
                    setPermanentAddress(text);
                    clearFieldError('permanentAddress');
                  }}
                  placeholder="House no., street, city"
                  placeholderTextColor={Colors.light.textMuted}
                  multiline
                  textAlignVertical="top"
                  maxLength={MAX_PERMANENT_ADDRESS_LENGTH}
                  accessibilityLabel="Permanent Address"
                  style={[
                    styles.input,
                    styles.textArea,
                    errors.permanentAddress && styles.inputError,
                  ]}
                />
                {errors.permanentAddress ? (
                  <Text style={styles.errorText}>{errors.permanentAddress}</Text>
                ) : null}
              </View>

              {/* F. Pincode | State */}
              <View style={styles.rowFields}>
                <View style={styles.halfField}>
                  <Text style={styles.label}>Pincode</Text>
                  <FocusTrackedInput
                    inputRef={pincodeRef}
                    value={pincode}
                    onChangeText={(text) => {
                      setPincode(sanitizeDigits(text, PINCODE_DIGIT_LENGTH));
                      clearFieldError('pincode');
                    }}
                    placeholder="6 digits"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="number-pad"
                    maxLength={PINCODE_DIGIT_LENGTH}
                    returnKeyType="done"
                    accessibilityLabel="Pincode"
                    style={[styles.input, errors.pincode && styles.inputError]}
                  />
                  {errors.pincode ? (
                    <Text style={styles.errorText}>{errors.pincode}</Text>
                  ) : null}
                </View>

                <View style={styles.halfField}>
                  <Text style={styles.label}>State</Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setStateSheetOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Select State"
                    style={({ pressed }) => [
                      styles.selectInput,
                      errors.stateCode && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectValue,
                        !displayedState && styles.selectPlaceholder,
                      ]}
                      numberOfLines={1}>
                      {displayedState || 'Select State'}
                    </Text>
                    <ChevronDown
                      size={17}
                      color={Colors.light.textSecondary}
                      strokeWidth={2}
                    />
                  </Pressable>
                  {errors.stateCode ? (
                    <Text style={styles.errorText}>{errors.stateCode}</Text>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        </KeyboardAwareScrollView>

        {/* Bottom Primary Save Button */}
        <View style={[styles.footer, { paddingBottom: bottomBarPadding }]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={handleSave}
              disabled={isSaving || isPickingPhoto}
              accessibilityRole="button"
              accessibilityLabel="Save Changes"
              accessibilityState={{ busy: isSaving, disabled: isSaving || isPickingPhoto }}
              style={({ pressed }) => [
                styles.saveButton,
                (isSaving || isPickingPhoto) && styles.saveButtonDisabled,
                pressed && !isSaving && styles.pressed,
              ]}>
              {isSaving ? (
                <ActivityIndicator size="small" color={Colors.light.surface} />
              ) : (
                <Text style={styles.saveButtonText}>Save Changes</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <TenantOptionSheet
        visible={genderSheetOpen}
        title="Select Gender"
        options={GENDER_OPTIONS}
        selectedValue={gender}
        onSelect={(value) => {
          setGender(value as TenantGender);
          clearFieldError('gender');
        }}
        onClose={() => setGenderSheetOpen(false)}
      />

      <TenantStateSheet
        visible={stateSheetOpen}
        selectedStateCode={stateCode}
        onSelect={handleSelectState}
        onClose={() => setStateSheetOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  header: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    alignItems: 'center',
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    minHeight: 54,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    alignItems: 'center',
    paddingBottom: 28,
  },
  formInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  photoSection: {
    alignItems: 'center',
    paddingTop: 22,
    paddingBottom: 22,
    gap: 10,
  },
  avatarButton: {
    position: 'relative',
    width: 104,
    height: 104,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarPressed: {
    opacity: 0.85,
  },
  avatarRing: {
    width: 100,
    height: 100,
    borderRadius: 50,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.primaryMuted,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.primaryMuted,
  },
  avatarInitials: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  cameraBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.primary,
    borderWidth: 2.5,
    borderColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoHelperText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  fieldsWrap: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  rowFields: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  halfField: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  requiredAsterisk: {
    color: Colors.light.expenseText,
    fontWeight: '600',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
  },
  selectInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectValue: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
  },
  selectPlaceholder: {
    color: Colors.light.textMuted,
  },
  phoneInputWrap: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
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
    marginHorizontal: 12,
  },
  phoneInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  textArea: {
    minHeight: 96,
    paddingTop: 12,
    paddingBottom: 12,
  },
  inputError: {
    borderColor: Colors.light.expenseText,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.expenseText,
  },
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  saveButton: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  missingBody: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: 10,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  missingBackBtn: {
    marginTop: 8,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingBackBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
