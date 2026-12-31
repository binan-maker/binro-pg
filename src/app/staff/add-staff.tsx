import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  ShieldCheck,
  UserRound,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import {
  AppPermissionsSheet,
  SelectRoleSheet,
} from '@/components/staff/staff-sheets';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  KeyboardAwareTextInput,
} from '@/components/ui/keyboard-aware-form';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { DEMO_OWNER_ID } from '@/lib/staff-service';
import {
  ALL_PERMISSION_KEYS,
  countEnabledPermissions,
  formatPropertyNamesList,
  getDefaultPermissionsForRole,
  getDefaultPermissionsForType,
  getRoleConfigByName,
  getStaffAssignedPropertyIds,
  getStaffPermissions,
  normalizeEmail,
  normalizeStaffStatus,
  normalizeStaffType,
  sanitizePhoneDigits10,
  sanitizeSalaryInput,
  validateStaffInvitationForm,
  type StaffFormErrors,
} from '@/lib/staff';
import { saveTenantAvatar } from '@/lib/tenant-image-storage';
import {
  ALL_PROPERTIES_ID,
  type StaffInvitation,
  type StaffPermissions,
  type StaffRoleConfig,
  type StaffStatus,
  type StaffType,
} from '@/types/home';

export default function AddOrEditStaffScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const params = useLocalSearchParams<{
    staffId?: string;
    propertyId?: string;
    staffType?: string;
  }>();

  const {
    isDemoMode,
    properties,
    staff,
    customStaffRoles,
    selectedPropertyId,
    createStaffInvitation,
    addCustomStaffRole,
    updateStaff,
  } = usePropertySelection();

  const editStaffId = typeof params.staffId === 'string' ? params.staffId.trim() : '';
  const editingMember = useMemo(
    () => (editStaffId ? staff.find((m) => m.id === editStaffId) ?? null : null),
    [editStaffId, staff]
  );
  const isEditMode = editingMember !== null;
  const isLegacyNoEmail = Boolean(
    editingMember && !(editingMember.email && editingMember.email.trim())
  );

  const paramPropertyId =
    typeof params.propertyId === 'string' && params.propertyId.trim()
      ? params.propertyId.trim()
      : '';
  const availablePropertyIds = useMemo(
    () => properties.map((p) => p.id),
    [properties]
  );

  const initialStaffType: StaffType = editingMember
    ? normalizeStaffType(editingMember)
    : params.staffType === 'admin'
      ? 'admin'
      : 'service';

  const initialPropertySelection = useMemo(() => {
    if (editingMember) {
      if (editingMember.allPropertiesAccess) {
        return { allPropertiesAccess: true, propertyIds: [...availablePropertyIds] };
      }
      return {
        allPropertiesAccess: false,
        propertyIds: getStaffAssignedPropertyIds(editingMember, availablePropertyIds),
      };
    }
    const scope = paramPropertyId || selectedPropertyId || ALL_PROPERTIES_ID;
    if (scope === ALL_PROPERTIES_ID || !properties.some((p) => p.id === scope)) {
      return { allPropertiesAccess: true, propertyIds: [...availablePropertyIds] };
    }
    return { allPropertiesAccess: false, propertyIds: [scope] };
  }, [editingMember, availablePropertyIds, paramPropertyId, selectedPropertyId, properties]);

  const [avatarUri, setAvatarUri] = useState(editingMember?.avatarUri ?? '');
  const [name, setName] = useState(editingMember?.name ?? '');
  const [email, setEmail] = useState(editingMember?.email ?? '');
  const [phone, setPhone] = useState(
    editingMember?.phone ? sanitizePhoneDigits10(editingMember.phone) : ''
  );
  const [whatsappSameAsPhone, setWhatsappSameAsPhone] = useState(
    editingMember?.whatsappSameAsPhone ?? true
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    editingMember?.whatsappNumber
      ? sanitizePhoneDigits10(editingMember.whatsappNumber)
      : ''
  );
  const [monthlySalaryText, setMonthlySalaryText] = useState(
    editingMember && typeof editingMember.monthlySalary === 'number'
      ? String(editingMember.monthlySalary)
      : ''
  );
  const [staffType, setStaffType] = useState<StaffType>(initialStaffType);
  const [role, setRole] = useState(editingMember?.role ?? '');
  const [roleId, setRoleId] = useState(editingMember?.roleId ?? '');
  const [customRole, setCustomRole] = useState(editingMember?.customRole ?? '');
  const [allPropertiesAccess, setAllPropertiesAccess] = useState(
    initialPropertySelection.allPropertiesAccess
  );
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>(
    initialPropertySelection.propertyIds
  );
  const [permissions, setPermissions] = useState<StaffPermissions>(() =>
    editingMember
      ? getStaffPermissions(editingMember)
      : getDefaultPermissionsForType(initialStaffType)
  );
  const [permissionsCustomized, setPermissionsCustomized] = useState(false);
  const [status, setStatus] = useState<StaffStatus>(
    editingMember ? normalizeStaffStatus(editingMember) : 'pending_invitation'
  );

  const [roleSheetOpen, setRoleSheetOpen] = useState(false);
  const [permissionsSheetOpen, setPermissionsSheetOpen] = useState(false);
  const [errors, setErrors] = useState<StaffFormErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isPickingPhoto, setIsPickingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [createdInvitation, setCreatedInvitation] = useState<StaffInvitation | null>(
    null
  );
  const submittingRef = useRef(false);

  const roleDefaultPermissions = useMemo(() => {
    if (roleId || role) {
      return getDefaultPermissionsForRole(roleId || role, staffType, customStaffRoles);
    }
    return getDefaultPermissionsForType(staffType);
  }, [roleId, role, staffType, customStaffRoles]);

  const enabledPermCount = countEnabledPermissions(permissions);
  const totalPermCount = ALL_PERMISSION_KEYS.length;

  const isFormReady = useMemo(() => {
    const check = validateStaffInvitationForm({
      isEditMode,
      isLegacyNoEmail,
      name,
      email,
      phone,
      whatsappSameAsPhone,
      whatsappNumber,
      monthlySalaryText,
      role,
      customRole,
      allPropertiesAccess,
      propertyIds: selectedPropertyIds,
      availablePropertyCount: properties.length,
    });
    return Object.keys(check).length === 0;
  }, [
    isEditMode,
    isLegacyNoEmail,
    name,
    email,
    phone,
    whatsappSameAsPhone,
    whatsappNumber,
    monthlySalaryText,
    role,
    customRole,
    allPropertiesAccess,
    selectedPropertyIds,
    properties.length,
  ]);

  const handlePickPhoto = async () => {
    if (isPickingPhoto || isSaving) return;
    setIsPickingPhoto(true);
    Keyboard.dismiss();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: 'Photo Permission Needed',
          message:
            'Allow photo library access to choose a profile photo for this staff member.',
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
      setIsPickingPhoto(false);
    }
  };

  const handleChangeStaffType = (nextType: StaffType) => {
    if (nextType === staffType) return;
    setStaffType(nextType);
    setRole('');
    setRoleId('');
    setCustomRole('');
    setPermissionsCustomized(false);
    setPermissions(getDefaultPermissionsForType(nextType));
    setErrors((prev) => ({ ...prev, role: undefined, customRole: undefined }));
  };

  const handleSelectRole = (roleConfig: StaffRoleConfig) => {
    setRole(roleConfig.roleName);
    setRoleId(roleConfig.id);
    if (!roleConfig.isCustomRole) {
      setCustomRole('');
    }
    setPermissions({ ...roleConfig.defaultPermissions });
    setPermissionsCustomized(false);
    setErrors((prev) => ({ ...prev, role: undefined, customRole: undefined }));
  };

  const handleToggleAllProperties = () => {
    setErrors((prev) => ({ ...prev, propertyAccess: undefined }));
    if (allPropertiesAccess) {
      setAllPropertiesAccess(false);
      setSelectedPropertyIds([]);
    } else {
      setAllPropertiesAccess(true);
      setSelectedPropertyIds([...availablePropertyIds]);
    }
  };

  const handleToggleProperty = (propertyId: string) => {
    setErrors((prev) => ({ ...prev, propertyAccess: undefined }));
    setSelectedPropertyIds((prev) => {
      const exists = prev.includes(propertyId);
      const next = exists ? prev.filter((id) => id !== propertyId) : [...prev, propertyId];
      setAllPropertiesAccess(
        availablePropertyIds.length > 0 && next.length === availablePropertyIds.length
      );
      return next;
    });
  };

  const handleSubmit = async () => {
    if (submittingRef.current || isSaving) return;
    const nextErrors = validateStaffInvitationForm({
      isEditMode,
      isLegacyNoEmail,
      name,
      email,
      phone,
      whatsappSameAsPhone,
      whatsappNumber,
      monthlySalaryText,
      role,
      customRole,
      allPropertiesAccess,
      propertyIds: selectedPropertyIds,
      availablePropertyCount: properties.length,
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    submittingRef.current = true;
    setIsSaving(true);
    Keyboard.dismiss();

    try {
      const salaryValue = Number(monthlySalaryText.replace(/,/g, '').trim());
      let savedAvatarUri = avatarUri.trim();
      if (savedAvatarUri && savedAvatarUri !== editingMember?.avatarUri) {
        try {
          savedAvatarUri = await saveTenantAvatar(
            editingMember?.id ?? `staff-${Date.now()}`,
            savedAvatarUri
          );
        } catch {
          // Keep original URI as fallback if local copy fails
        }
      }

      let resolvedRoleId = roleId;
      let resolvedRoleName = role;
      let resolvedCustomRole =
        role === 'Custom Role' || role === 'Other' ? customRole.trim() : undefined;

      if (!resolvedRoleId && role) {
        const matched = getRoleConfigByName(role, staffType, customStaffRoles);
        resolvedRoleId = matched?.id ?? `${staffType}_custom`;
      }

      // Save reusable custom role definition when user adds a Custom Role
      if (
        (role === 'Custom Role' || role === 'Other') &&
        resolvedCustomRole &&
        !customStaffRoles.some(
          (r) =>
            r.staffType === staffType &&
            r.roleName.toLowerCase() === resolvedCustomRole!.toLowerCase()
        )
      ) {
        const savedRole = addCustomStaffRole({
          roleName: resolvedCustomRole,
          staffType,
          defaultPermissions: permissions,
        });
        resolvedRoleId = savedRole.id;
        resolvedRoleName = savedRole.roleName;
        resolvedCustomRole = undefined;
      }

      const normalizedEmail = normalizeEmail(email);

      if (isEditMode && editingMember) {
        updateStaff(editingMember.id, {
          name,
          email: normalizedEmail || undefined,
          phone: phone.trim() || undefined,
          whatsappSameAsPhone,
          whatsappNumber: whatsappSameAsPhone ? phone.trim() : whatsappNumber.trim(),
          monthlySalary: salaryValue,
          staffType,
          roleId: resolvedRoleId || undefined,
          role: resolvedRoleName,
          customRole: resolvedCustomRole,
          status,
          permissions,
          avatarUri: savedAvatarUri || undefined,
          allPropertiesAccess,
          assignedPropertyIds: allPropertiesAccess
            ? availablePropertyIds
            : selectedPropertyIds,
        });
        router.back();
        return;
      }

      const profileFullName = profile
        ? [profile.first_name, profile.middle_name, profile.last_name]
            .filter((part): part is string => Boolean(part && part.trim()))
            .join(' ')
            .trim()
        : '';
      const ownerName =
        profileFullName ||
        (user?.email ? user.email.split('@')[0] : '') ||
        'Property Owner';

      const authenticatedOwnerId = user?.id?.trim() ?? '';
      if (!isDemoMode && !authenticatedOwnerId) {
        setNotice({
          title: 'Sign-In Required',
          message:
            'Please sign in with your property owner account before creating a staff invitation.',
        });
        return;
      }

      const resolvedOwnerId = isDemoMode ? DEMO_OWNER_ID : authenticatedOwnerId;

      const result = createStaffInvitation({
        ownerId: resolvedOwnerId,
        ownerName,
        name: name.trim(),
        email: normalizedEmail,
        phone: phone.trim() || undefined,
        whatsappSameAsPhone,
        whatsappNumber: whatsappSameAsPhone
          ? phone.trim() || undefined
          : whatsappNumber.trim() || undefined,
        monthlySalary: salaryValue,
        staffType,
        roleId: resolvedRoleId || `${staffType}_custom`,
        role: resolvedRoleName,
        customRole: resolvedCustomRole,
        propertyIds: allPropertiesAccess ? availablePropertyIds : selectedPropertyIds,
        allPropertiesAccess,
        permissions,
        avatarUri: savedAvatarUri || undefined,
      });

      if (!result.ok) {
        setNotice({
          title:
            result.code === 'duplicate_invitation'
              ? 'Invitation Already Exists'
              : result.code === 'owner_auth_required'
                ? 'Sign-In Required'
                : 'Could Not Create Invitation',
          message: result.message,
        });
        return;
      }

      setCreatedInvitation(result.data.invitation);
    } finally {
      submittingRef.current = false;
      setIsSaving(false);
    }
  };

  if (createdInvitation) {
    const propertySummary = formatPropertyNamesList(
      createdInvitation.propertyIds,
      createdInvitation.allPropertiesAccess,
      properties
    );
    const displayRole =
      createdInvitation.customRole || createdInvitation.roleName;

    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="addStaffConfirmBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.replace('/staff')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Back to Manage Staff"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle}>Invitation Ready</Text>
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.confirmationScrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.confirmationInner}>
            <View style={styles.confirmHeroIcon}>
              <CheckCircle2 size={44} color="#16A34A" strokeWidth={2} />
            </View>
            <Text style={styles.confirmTitle}>Invitation Ready</Text>
            <Text style={styles.confirmSubtitle}>
              Saved locally for {createdInvitation.fullName}. They can accept it by signing in with this exact Google email once email delivery is connected.
            </Text>

            <View style={styles.confirmCard}>
              <ConfirmRow label="Staff Name" value={createdInvitation.fullName} />
              <ConfirmRow label="Email" value={createdInvitation.email} />
              <ConfirmRow
                label="Staff Type"
                value={
                  createdInvitation.staffType === 'admin'
                    ? 'Admin Staff'
                    : 'Service Staff'
                }
              />
              <ConfirmRow label="Role" value={displayRole} />
              <ConfirmRow label="Assigned Properties" value={propertySummary} />
              <View style={styles.confirmRowLast}>
                <Text style={styles.confirmLabel}>Status</Text>
                <View style={styles.pendingPill}>
                  <Text style={styles.pendingPillText}>Pending</Text>
                </View>
              </View>
            </View>

            <View style={styles.localNoticeBox}>
              <Info size={18} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.localNoticeText}>
                Email delivery is not connected in this local build. No email has been sent. You can preview how the staff member will accept this invitation below.
              </Text>
            </View>

            <Pressable
              onPress={() =>
                router.replace({
                  pathname: '/staff/invitation',
                  params: {
                    invitationId: createdInvitation.id,
                    email: createdInvitation.email,
                  },
                })
              }
              accessibilityRole="button"
              style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
              <Text style={styles.submitText}>Simulate Staff Onboarding</Text>
            </Pressable>

            <Pressable
              onPress={() => router.replace('/staff')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.secondaryBtnText}>Back to Manage Staff</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const isCustomRoleSelected = role === 'Custom Role' || role === 'Other';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="addStaffBgGrad" />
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
          <Text style={styles.headerTitle}>
            {isEditMode ? 'Edit Staff Member' : 'Add Staff Member'}
          </Text>
        </View>
      </View>

      <KeyboardAwareForm bottomSafeAreaInset={0}>
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.formInner}>
            {/* Profile Photo Picker matching image_000b7730.png */}
            <View style={styles.avatarSection}>
              <Pressable
                onPress={() => void handlePickPhoto()}
                accessibilityRole="button"
                accessibilityLabel={avatarUri ? 'Change staff photo' : 'Add staff photo'}
                style={({ pressed }) => [styles.avatarWrap, pressed && styles.pressed]}>
                <View style={styles.avatarCircle}>
                  {avatarUri ? (
                    <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
                  ) : (
                    <UserRound size={42} color="#94A3B8" strokeWidth={1.6} />
                  )}
                </View>
                <View style={styles.cameraBadge}>
                  <Camera size={16} color={Colors.light.surface} strokeWidth={2.2} />
                </View>
              </Pressable>

              <Pressable
                onPress={() => void handlePickPhoto()}
                hitSlop={8}
                accessibilityRole="button">
                <Text style={styles.addPhotoLink}>
                  {avatarUri ? 'Change photo (optional)' : 'Add photo (optional)'}
                </Text>
              </Pressable>
            </View>

            {/* Full Name * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Full Name <Text style={styles.required}>*</Text>
              </Text>
              <KeyboardAwareTextInput
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                placeholder="e.g. Ramesh Kumar"
                placeholderTextColor={Colors.light.textDisabled}
                autoCapitalize="words"
                accessibilityLabel="Full Name"
                style={[styles.textInput, Boolean(errors.name) && styles.inputError]}
              />
              {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}
            </View>

            {/* Email Address * (Primary staff login identity) */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Email Address{' '}
                {!isEditMode || !isLegacyNoEmail ? (
                  <Text style={styles.required}>*</Text>
                ) : null}
              </Text>
              <KeyboardAwareTextInput
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
                placeholder="e.g. ramesh@gmail.com"
                placeholderTextColor={Colors.light.textDisabled}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Email Address"
                style={[styles.textInput, Boolean(errors.email) && styles.inputError]}
              />
              <Text style={styles.helperText}>
                They will use this email with Continue with Google to join your property.
              </Text>
              {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}
            </View>

            {/* Phone Number (Optional contact only) */}
            <View style={styles.field}>
              <Text style={styles.label}>Phone Number</Text>
              <KeyboardAwareTextInput
                value={phone}
                onChangeText={(text) => {
                  setPhone(sanitizePhoneDigits10(text));
                  if (errors.phone) setErrors((prev) => ({ ...prev, phone: undefined }));
                }}
                placeholder="10-digit mobile number (optional)"
                placeholderTextColor={Colors.light.textDisabled}
                keyboardType="phone-pad"
                maxLength={10}
                accessibilityLabel="Phone Number"
                style={[styles.textInput, Boolean(errors.phone) && styles.inputError]}
              />
              <Text style={styles.helperText}>
                Optional contact number for calls and quick communication.
              </Text>
              {errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}
            </View>

            {/* WhatsApp Number */}
            <View style={styles.field}>
              <Text style={styles.label}>WhatsApp Number</Text>
              <Pressable
                onPress={() => {
                  setWhatsappSameAsPhone((prev) => !prev);
                  setErrors((prev) => ({ ...prev, whatsappNumber: undefined }));
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: whatsappSameAsPhone }}
                style={styles.checkboxRow}>
                <View
                  style={[
                    styles.checkbox,
                    whatsappSameAsPhone && styles.checkboxChecked,
                  ]}>
                  {whatsappSameAsPhone ? (
                    <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                  ) : null}
                </View>
                <Text style={styles.checkboxLabel}>Same as phone number</Text>
              </Pressable>

              {!whatsappSameAsPhone ? (
                <KeyboardAwareTextInput
                  value={whatsappNumber}
                  onChangeText={(text) => {
                    setWhatsappNumber(sanitizePhoneDigits10(text));
                    if (errors.whatsappNumber) {
                      setErrors((prev) => ({ ...prev, whatsappNumber: undefined }));
                    }
                  }}
                  placeholder="10-digit WhatsApp number (optional)"
                  placeholderTextColor={Colors.light.textDisabled}
                  keyboardType="phone-pad"
                  maxLength={10}
                  accessibilityLabel="WhatsApp Number"
                  style={[
                    styles.textInput,
                    styles.waInputOffset,
                    Boolean(errors.whatsappNumber) && styles.inputError,
                  ]}
                />
              ) : null}
              {errors.whatsappNumber ? (
                <Text style={styles.errorText}>{errors.whatsappNumber}</Text>
              ) : null}
            </View>

            {/* Monthly Salary * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Monthly Salary <Text style={styles.required}>*</Text>
              </Text>
              <View
                style={[
                  styles.amountCard,
                  Boolean(errors.monthlySalary) && styles.inputError,
                ]}>
                <Text style={styles.currencyPrefix}>₹</Text>
                <KeyboardAwareTextInput
                  value={monthlySalaryText}
                  onChangeText={(text) => {
                    setMonthlySalaryText(sanitizeSalaryInput(text));
                    if (errors.monthlySalary) {
                      setErrors((prev) => ({ ...prev, monthlySalary: undefined }));
                    }
                  }}
                  placeholder="0"
                  placeholderTextColor={Colors.light.textDisabled}
                  keyboardType="number-pad"
                  accessibilityLabel="Monthly Salary"
                  style={styles.amountInput}
                />
              </View>
              {errors.monthlySalary ? (
                <Text style={styles.errorText}>{errors.monthlySalary}</Text>
              ) : null}
            </View>

            {/* Staff Type * two side-by-side radio cards */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Staff Type <Text style={styles.required}>*</Text>
              </Text>
              <View style={styles.typeRow}>
                <Pressable
                  onPress={() => handleChangeStaffType('admin')}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: staffType === 'admin' }}
                  style={({ pressed }) => [
                    styles.typeCard,
                    staffType === 'admin' && styles.typeCardSelected,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.typeCardHeader}>
                    <Text
                      style={[
                        styles.typeTitle,
                        staffType === 'admin' && styles.typeTitleSelected,
                      ]}>
                      Admin Staff
                    </Text>
                    <View
                      style={[
                        styles.radioOuter,
                        staffType === 'admin' && styles.radioOuterSelected,
                      ]}>
                      {staffType === 'admin' ? <View style={styles.radioInner} /> : null}
                    </View>
                  </View>
                  <Text style={styles.typeSubtitle}>
                    Runs the PG: manager, warden, accountant...
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => handleChangeStaffType('service')}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: staffType === 'service' }}
                  style={({ pressed }) => [
                    styles.typeCard,
                    staffType === 'service' && styles.typeCardSelected,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.typeCardHeader}>
                    <Text
                      style={[
                        styles.typeTitle,
                        staffType === 'service' && styles.typeTitleSelected,
                      ]}>
                      Service Staff
                    </Text>
                    <View
                      style={[
                        styles.radioOuter,
                        staffType === 'service' && styles.radioOuterSelected,
                      ]}>
                      {staffType === 'service' ? <View style={styles.radioInner} /> : null}
                    </View>
                  </View>
                  <Text style={styles.typeSubtitle}>
                    Daily work: cleaner, security, cook...
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Role * dropdown */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Role <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setRoleSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Select Role"
                style={({ pressed }) => [
                  styles.dropdownCard,
                  Boolean(errors.role) && styles.inputError,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[styles.dropdownText, !role && styles.placeholderText]}
                  numberOfLines={1}>
                  {role ||
                    (staffType === 'admin'
                      ? 'Select admin role'
                      : 'Select service role')}
                </Text>
                <ChevronDown size={20} color={Colors.light.textMuted} strokeWidth={2} />
              </Pressable>
              {errors.role ? <Text style={styles.errorText}>{errors.role}</Text> : null}
            </View>

            {/* Custom Role input when Custom Role / Other is chosen */}
            {isCustomRoleSelected ? (
              <View style={styles.field}>
                <Text style={styles.label}>
                  Custom Role Name <Text style={styles.required}>*</Text>
                </Text>
                <KeyboardAwareTextInput
                  value={customRole}
                  onChangeText={(text) => {
                    setCustomRole(text);
                    if (errors.customRole) {
                      setErrors((prev) => ({ ...prev, customRole: undefined }));
                    }
                  }}
                  placeholder="e.g. Night Warden, Kitchen Helper"
                  placeholderTextColor={Colors.light.textDisabled}
                  accessibilityLabel="Custom Role Name"
                  style={[
                    styles.textInput,
                    Boolean(errors.customRole) && styles.inputError,
                  ]}
                />
                {errors.customRole ? (
                  <Text style={styles.errorText}>{errors.customRole}</Text>
                ) : null}
              </View>
            ) : null}

            {/* Property Access * */}
            {properties.length > 0 ? (
              <View style={styles.field}>
                <Text style={styles.label}>
                  Property Access <Text style={styles.required}>*</Text>
                </Text>
                <View
                  style={[
                    styles.propertyAccessCard,
                    Boolean(errors.propertyAccess) && styles.inputError,
                  ]}>
                  <Pressable
                    onPress={handleToggleAllProperties}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: allPropertiesAccess }}
                    style={styles.propOptionRow}>
                    <View style={styles.propIconWrap}>
                      <Building2 size={17} color={Colors.light.primary} strokeWidth={2} />
                    </View>
                    <Text style={styles.propOptionTitle}>All Properties</Text>
                    <View
                      style={[
                        styles.checkbox,
                        allPropertiesAccess && styles.checkboxChecked,
                      ]}>
                      {allPropertiesAccess ? (
                        <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                      ) : null}
                    </View>
                  </Pressable>

                  <View style={styles.propDivider} />

                  {properties.map((prop) => {
                    const checked =
                      allPropertiesAccess || selectedPropertyIds.includes(prop.id);
                    return (
                      <Pressable
                        key={prop.id}
                        onPress={() => handleToggleProperty(prop.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        style={styles.propOptionRow}>
                        <Text style={styles.propNameText} numberOfLines={1}>
                          {prop.name}
                        </Text>
                        <View
                          style={[
                            styles.checkbox,
                            checked && styles.checkboxChecked,
                          ]}>
                          {checked ? (
                            <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                {errors.propertyAccess ? (
                  <Text style={styles.errorText}>{errors.propertyAccess}</Text>
                ) : null}
              </View>
            ) : null}

            {/* App Permissions Preview & Customize */}
            <View style={styles.field}>
              <Text style={styles.label}>App Permissions</Text>
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setPermissionsSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Customize App Permissions"
                style={({ pressed }) => [styles.permSummaryCard, pressed && styles.pressed]}>
                <View style={styles.permSummaryIcon}>
                  <ShieldCheck size={20} color="#16A34A" strokeWidth={2} />
                </View>
                <View style={styles.permSummaryText}>
                  <Text style={styles.permSummaryTitle}>
                    {`${enabledPermCount} of ${totalPermCount} permissions enabled`}
                  </Text>
                  <Text style={styles.permSummarySub}>
                    {permissionsCustomized
                      ? 'Customized for this invitation'
                      : role
                        ? `Pre-filled from ${isCustomRoleSelected && customRole.trim() ? customRole.trim() : role}`
                        : `Default for ${staffType === 'admin' ? 'Admin Staff' : 'Service Staff'}`}
                  </Text>
                </View>
                <Text style={styles.customizeLink}>Customize</Text>
              </Pressable>
            </View>

            {/* Status toggle (Edit mode only for active/inactive staff) */}
            {isEditMode &&
            (editingMember?.status === 'active' ||
              editingMember?.status === 'inactive' ||
              !editingMember?.status) ? (
              <View style={styles.field}>
                <Text style={styles.label}>Status</Text>
                <View style={styles.statusRow}>
                  {(['active', 'inactive'] as const).map((item) => {
                    const active = status === item;
                    return (
                      <Pressable
                        key={item}
                        onPress={() => setStatus(item)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        style={[styles.statusPill, active && styles.statusPillActive]}>
                        <Text
                          style={[
                            styles.statusPillText,
                            active && styles.statusPillTextActive,
                          ]}>
                          {item === 'active' ? 'Active' : 'Inactive'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        </KeyboardAwareScrollView>

        {/* Pinned Bottom Button — stays anchored behind Android keyboard */}
        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, Spacing.three),
              paddingLeft: Math.max(insets.left, Spacing.three),
              paddingRight: Math.max(insets.right, Spacing.three),
            },
          ]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={() => void handleSubmit()}
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel={isEditMode ? 'Save Changes' : 'Send Invitation'}
              style={({ pressed }) => [
                styles.submitBtn,
                (!isFormReady || isSaving) && styles.submitBtnMuted,
                pressed && !isSaving && styles.pressed,
              ]}>
              <Text style={styles.submitText}>
                {isSaving
                  ? isEditMode
                    ? 'Saving...'
                    : 'Creating...'
                  : isEditMode
                    ? 'Save Changes'
                    : 'Send Invitation'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <SelectRoleSheet
        visible={roleSheetOpen}
        staffType={staffType}
        selectedRole={role}
        customRoles={customStaffRoles}
        onSelect={handleSelectRole}
        onClose={() => setRoleSheetOpen(false)}
      />

      <AppPermissionsSheet
        visible={permissionsSheetOpen}
        staffName={name.trim() || 'New Staff'}
        roleLabel={
          isCustomRoleSelected && customRole.trim()
            ? customRole.trim()
            : role || (staffType === 'admin' ? 'Admin Staff' : 'Service Staff')
        }
        initialPermissions={permissions}
        defaultPermissions={roleDefaultPermissions}
        saveLabel="Apply Permissions"
        onSave={(nextPermissions) => {
          setPermissions(nextPermissions);
          setPermissionsCustomized(true);
        }}
        onClose={() => setPermissionsSheetOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

function ConfirmRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.confirmRow}>
      <Text style={styles.confirmLabel}>{label}</Text>
      <Text style={styles.confirmValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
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
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  headerTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  scroll: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 18,
    paddingBottom: Spacing.four,
  },
  formInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 18,
  },
  avatarSection: {
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  avatarWrap: {
    position: 'relative',
    width: 96,
    height: 96,
  },
  avatarCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.light.primary,
    borderWidth: 2,
    borderColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoLink: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: '#DC2626',
  },
  textInput: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.light.text,
  },
  waInputOffset: {
    marginTop: 6,
  },
  helperText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
    marginTop: -2,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxChecked: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  checkboxLabel: {
    fontSize: 14.5,
    color: Colors.light.text,
  },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '500',
    color: Colors.light.textMuted,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    fontWeight: '500',
    color: Colors.light.text,
    paddingVertical: 12,
    fontVariant: ['tabular-nums'],
  },
  typeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  typeCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    padding: 14,
    gap: 6,
  },
  typeCardSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: '#F8FBFF',
  },
  typeCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  typeTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
    flexShrink: 1,
  },
  typeTitleSelected: {
    color: Colors.light.primary,
  },
  typeSubtitle: {
    fontSize: 12,
    lineHeight: 16.5,
    color: Colors.light.textMuted,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderWidth: 2,
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  dropdownCard: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dropdownText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textDisabled,
  },
  propertyAccessCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  propOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingVertical: 8,
  },
  propIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  propOptionTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  propNameText: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  propDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E8F0',
    marginVertical: 2,
  },
  permSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: '#F8FAFC',
    padding: 14,
  },
  permSummaryIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  permSummaryText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  permSummaryTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  permSummarySub: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  customizeLink: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  statusRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statusPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surface,
  },
  statusPillActive: {
    borderColor: Colors.light.primary,
    backgroundColor: '#EAF2FF',
  },
  statusPillText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  statusPillTextActive: {
    color: Colors.light.primary,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  footer: {
    paddingTop: 12,
    backgroundColor: Colors.light.surface,
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  submitBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnMuted: {
    backgroundColor: '#A3BCEE',
  },
  submitText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  secondaryBtn: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  confirmationScrollContent: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 28,
  },
  confirmationInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 16,
  },
  confirmHeroIcon: {
    alignSelf: 'center',
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmTitle: {
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  confirmSubtitle: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    paddingHorizontal: 8,
  },
  confirmCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 14,
    marginTop: 4,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  confirmRowLast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
  },
  confirmLabel: {
    fontSize: 14,
    color: '#64748B',
  },
  confirmValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  pendingPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
  },
  pendingPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#B45309',
  },
  localNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#EAF2FF',
    borderRadius: 12,
    padding: 14,
  },
  localNoticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: '#1E3A8A',
  },
  pressed: {
    opacity: 0.72,
  },
});
