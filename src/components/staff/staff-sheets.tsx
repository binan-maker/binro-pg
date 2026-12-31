import {
  Building2,
  Check,
  ChevronRight,
  LogIn,
  Mail,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import {
  ALL_PERMISSION_KEYS,
  STAFF_PERMISSION_GROUPS,
  countEnabledPermissions,
  getEffectiveInvitationStatus,
  getInvitationStatusDisplay,
  getRoleConfigsForType,
  normalizeEmail,
} from '@/lib/staff';
import type {
  StaffInvitation,
  StaffMembership,
  StaffPermissionKey,
  StaffPermissions,
  StaffRoleConfig,
  StaffStatus,
  StaffType,
} from '@/types/home';

/* -------------------------------------------------------------------------- */
/*                         Select Role Bottom Sheet                           */
/*                     Matches image_896b5833.png 1:1                         */
/* -------------------------------------------------------------------------- */

export function SelectRoleSheet({
  visible,
  staffType,
  selectedRole,
  customRoles = [],
  onSelect,
  onClose,
}: {
  visible: boolean;
  staffType: StaffType;
  selectedRole: string;
  customRoles?: readonly StaffRoleConfig[];
  onSelect: (roleConfig: StaffRoleConfig) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const options = getRoleConfigsForType(staffType, customRoles);
  const title = staffType === 'admin' ? 'Select Admin Role' : 'Select Service Role';

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel={`Close ${title} sheet`}
      sheetStyle={[
        styles.blueSheet,
        {
          maxHeight: Math.max(380, Math.round(height * 0.8)),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 6,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>{title}</Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.sheetDivider} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.roleList}>
        {options.map((roleConfig) => {
          const isSelected = roleConfig.roleName === selectedRole;
          return (
            <Pressable
              key={roleConfig.id}
              onPress={() => {
                onSelect(roleConfig);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              style={({ pressed }) => [styles.roleRow, pressed && styles.pressed]}>
              <View style={styles.roleTextWrap}>
                <View style={styles.roleTitleLine}>
                  <Text
                    style={[
                      styles.roleLabel,
                      isSelected && styles.roleLabelSelected,
                    ]}>
                    {roleConfig.roleName}
                  </Text>
                  {!roleConfig.isSystemRole ? (
                    <View style={styles.customRoleBadge}>
                      <Text style={styles.customRoleBadgeText}>Custom</Text>
                    </View>
                  ) : null}
                </View>
                {roleConfig.description ? (
                  <Text style={styles.roleDescription} numberOfLines={2}>
                    {roleConfig.description}
                  </Text>
                ) : null}
              </View>
              <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                {isSelected ? <View style={styles.radioInner} /> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Manage Access Bottom Sheet                         */
/*                     Matches image_7038577e.png 1:1                         */
/* -------------------------------------------------------------------------- */

export function ManageAccessSheet({
  visible,
  onPressPropertyAccess,
  onPressAppPermissions,
  onClose,
}: {
  visible: boolean;
  onPressPropertyAccess: () => void;
  onPressAppPermissions: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close Manage Access sheet"
      sheetStyle={[
        styles.blueSheet,
        {
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 8,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>Manage Access</Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Manage Access"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.accessList}>
        <Pressable
          onPress={() => {
            onClose();
            onPressPropertyAccess();
          }}
          accessibilityRole="button"
          accessibilityLabel="Property Access"
          style={({ pressed }) => [styles.accessRow, pressed && styles.pressed]}>
          <View style={styles.accessIconBlue}>
            <Building2 size={21} color={Colors.light.primary} strokeWidth={1.9} />
          </View>
          <View style={styles.accessTextWrap}>
            <Text style={styles.accessTitle}>Property Access</Text>
            <Text style={styles.accessSubtitle}>Choose which properties they work in</Text>
          </View>
          <ChevronRight size={20} color={Colors.light.textMuted} strokeWidth={2} />
        </Pressable>

        <Pressable
          onPress={() => {
            onClose();
            onPressAppPermissions();
          }}
          accessibilityRole="button"
          accessibilityLabel="App Permissions"
          style={({ pressed }) => [styles.accessRow, pressed && styles.pressed]}>
          <View style={styles.accessIconGreen}>
            <ShieldCheck size={21} color="#16A34A" strokeWidth={2} />
          </View>
          <View style={styles.accessTextWrap}>
            <Text style={styles.accessTitle}>App Permissions</Text>
            <Text style={styles.accessSubtitle}>Choose what they can see and do in the app</Text>
          </View>
          <ChevronRight size={20} color={Colors.light.textMuted} strokeWidth={2} />
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Grouped App Permissions Bottom Sheet                   */
/* -------------------------------------------------------------------------- */

export function AppPermissionsSheet({
  visible,
  staffName,
  roleLabel,
  initialPermissions,
  defaultPermissions,
  saveLabel = 'Save Permissions',
  onSave,
  onClose,
}: {
  visible: boolean;
  staffName: string;
  roleLabel?: string;
  initialPermissions: StaffPermissions;
  defaultPermissions?: StaffPermissions;
  saveLabel?: string;
  onSave: (permissions: StaffPermissions) => void;
  onClose: () => void;
}) {
  if (!visible) return null;

  return (
    <AppPermissionsSheetContent
      staffName={staffName}
      roleLabel={roleLabel}
      initialPermissions={initialPermissions}
      defaultPermissions={defaultPermissions}
      saveLabel={saveLabel}
      onSave={onSave}
      onClose={onClose}
    />
  );
}

function AppPermissionsSheetContent({
  staffName,
  roleLabel,
  initialPermissions,
  defaultPermissions,
  saveLabel,
  onSave,
  onClose,
}: {
  staffName: string;
  roleLabel?: string;
  initialPermissions: StaffPermissions;
  defaultPermissions?: StaffPermissions;
  saveLabel: string;
  onSave: (permissions: StaffPermissions) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState<StaffPermissions>(() => ({ ...initialPermissions }));

  const enabledCount = countEnabledPermissions(draft);
  const totalCount = ALL_PERMISSION_KEYS.length;

  const toggle = (key: StaffPermissionKey) => {
    setDraft((prev) => {
      const nextValue = !prev[key];
      const next: StaffPermissions = { ...prev, [key]: nextValue };
      // Keep parent visibility consistent when granting action permissions
      if (nextValue) {
        if (
          key === 'addTenants' ||
          key === 'editTenants' ||
          key === 'removeTenants'
        ) {
          next.viewTenants = true;
        }
        if (
          key === 'viewCollections' ||
          key === 'recordPayments' ||
          key === 'addDues' ||
          key === 'addExpenses' ||
          key === 'viewReports'
        ) {
          next.viewFinance = true;
        }
        if (key === 'manageRooms' || key === 'editProperty') {
          next.viewProperties = true;
        }
        if (
          key === 'inviteStaff' ||
          key === 'manageStaff' ||
          key === 'changeStaffPermissions'
        ) {
          next.viewStaff = true;
        }
        if (key === 'manageSettings') {
          next.viewSettings = true;
        }
      }
      return next;
    });
  };

  return (
    <SheetOverlayModal
      visible
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close App Permissions sheet"
      sheetStyle={[
        styles.blueSheet,
        {
          maxHeight: Math.max(460, Math.round(height * 0.86)),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 6,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.sheetHeader}>
        <View style={styles.permHeaderText}>
          <Text style={styles.sheetTitle}>App Permissions</Text>
          <Text style={styles.permHeaderSub} numberOfLines={1}>
            {`${staffName}${roleLabel ? ` · ${roleLabel}` : ''} (${enabledCount}/${totalCount})`}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close App Permissions"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      {defaultPermissions ? (
        <View style={styles.permMetaBar}>
          <Text style={styles.permMetaText}>
            Changes apply to this staff member only
          </Text>
          <Pressable
            onPress={() => setDraft({ ...defaultPermissions })}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Reset to role default"
            style={({ pressed }) => [styles.resetDefaultBtn, pressed && styles.pressed]}>
            <RotateCcw size={13} color={Colors.light.primary} strokeWidth={2.2} />
            <Text style={styles.resetDefaultText}>Reset default</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.sheetDivider} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.permList}>
        {STAFF_PERMISSION_GROUPS.map((group) => (
          <View key={group.id} style={styles.permGroup}>
            <Text style={styles.permGroupTitle}>{group.title}</Text>
            <View style={styles.permGroupCard}>
              {group.items.map((item, idx) => {
                const enabled = draft[item.key] === true;
                const isLast = idx === group.items.length - 1;
                return (
                  <View
                    key={item.key}
                    style={[styles.permRow, !isLast && styles.permRowBorder]}>
                    <View style={styles.permTextWrap}>
                      <Text style={styles.permTitle}>{item.title}</Text>
                      <Text style={styles.permSubtitle}>{item.subtitle}</Text>
                    </View>
                    <Switch
                      value={enabled}
                      onValueChange={() => toggle(item.key)}
                      trackColor={{ false: '#CBD5E1', true: Colors.light.primary }}
                      thumbColor={Colors.light.surface}
                    />
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      <Pressable
        onPress={() => {
          onSave(draft);
          onClose();
        }}
        accessibilityRole="button"
        accessibilityLabel={saveLabel}
        style={({ pressed }) => [styles.primarySheetBtn, pressed && styles.pressed]}>
        <Text style={styles.primarySheetBtnText}>{saveLabel}</Text>
      </Pressable>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                          Staff Filter Bottom Sheet                         */
/* -------------------------------------------------------------------------- */

export type StaffStatusFilter = 'all' | StaffStatus;

const STAFF_FILTER_STATUS_OPTIONS: readonly { id: StaffStatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'pending_invitation', label: 'Pending' },
  { id: 'declined', label: 'Declined' },
  { id: 'expired', label: 'Expired' },
  { id: 'revoked', label: 'Revoked' },
  { id: 'removed', label: 'Removed' },
  { id: 'inactive', label: 'Inactive' },
];

export function StaffFilterSheet({
  visible,
  staffType,
  customRoles = [],
  statusFilter,
  roleFilter,
  onApply,
  onOpenSimulateSignIn,
  onClose,
}: {
  visible: boolean;
  staffType: StaffType;
  customRoles?: readonly StaffRoleConfig[];
  statusFilter: StaffStatusFilter;
  roleFilter: string;
  onApply: (next: { status: StaffStatusFilter; role: string }) => void;
  onOpenSimulateSignIn?: () => void;
  onClose: () => void;
}) {
  if (!visible) return null;

  return (
    <StaffFilterSheetContent
      staffType={staffType}
      customRoles={customRoles}
      statusFilter={statusFilter}
      roleFilter={roleFilter}
      onApply={onApply}
      onOpenSimulateSignIn={onOpenSimulateSignIn}
      onClose={onClose}
    />
  );
}

function StaffFilterSheetContent({
  staffType,
  customRoles,
  statusFilter,
  roleFilter,
  onApply,
  onOpenSimulateSignIn,
  onClose,
}: {
  staffType: StaffType;
  customRoles: readonly StaffRoleConfig[];
  statusFilter: StaffStatusFilter;
  roleFilter: string;
  onApply: (next: { status: StaffStatusFilter; role: string }) => void;
  onOpenSimulateSignIn?: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [draftStatus, setDraftStatus] = useState<StaffStatusFilter>(statusFilter);
  const [draftRole, setDraftRole] = useState<string>(roleFilter);
  const roleConfigs = getRoleConfigsForType(staffType, customRoles);

  return (
    <SheetOverlayModal
      visible
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close Filter Staff sheet"
      sheetStyle={[
        styles.blueSheet,
        {
          maxHeight: Math.max(420, Math.round(height * 0.82)),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 6,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>Filter Staff</Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Filter Staff"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.filterSection}>
          <Text style={styles.filterSectionLabel}>Status</Text>
          <View style={styles.filterOptionWrap}>
            {STAFF_FILTER_STATUS_OPTIONS.map((item) => {
              const active = draftStatus === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setDraftStatus(item.id)}
                  accessibilityRole="button"
                  style={[styles.filterChip, active && styles.filterChipActive]}>
                  {active ? (
                    <Check size={14} color={Colors.light.surface} strokeWidth={2.6} />
                  ) : null}
                  <Text
                    style={[
                      styles.filterChipText,
                      active && styles.filterChipTextActive,
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.filterSection}>
          <Text style={styles.filterSectionLabel}>Role</Text>
          <View style={styles.filterOptionWrap}>
            <Pressable
              onPress={() => setDraftRole('')}
              accessibilityRole="button"
              style={[styles.filterChip, draftRole === '' && styles.filterChipActive]}>
              <Text
                style={[
                  styles.filterChipText,
                  draftRole === '' && styles.filterChipTextActive,
                ]}>
                All Roles
              </Text>
            </Pressable>
            {roleConfigs.map((cfg) => {
              const active = draftRole === cfg.roleName;
              return (
                <Pressable
                  key={cfg.id}
                  onPress={() => setDraftRole(cfg.roleName)}
                  accessibilityRole="button"
                  style={[styles.filterChip, active && styles.filterChipActive]}>
                  <Text
                    style={[
                      styles.filterChipText,
                      active && styles.filterChipTextActive,
                    ]}>
                    {cfg.roleName}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {onOpenSimulateSignIn ? (
          <Pressable
            onPress={() => {
              onClose();
              onOpenSimulateSignIn();
            }}
            accessibilityRole="button"
            accessibilityLabel="Simulate Staff Sign-In"
            style={({ pressed }) => [styles.simulateRowBtn, pressed && styles.pressed]}>
            <View style={styles.accessIconBlue}>
              <LogIn size={19} color={Colors.light.primary} strokeWidth={2} />
            </View>
            <View style={styles.accessTextWrap}>
              <Text style={styles.simulateRowTitle}>Simulate Staff Sign-In</Text>
              <Text style={styles.accessSubtitle}>
                Test onboarding or preview an accepted staff account locally
              </Text>
            </View>
            <ChevronRight size={18} color={Colors.light.textMuted} strokeWidth={2} />
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={styles.filterFooterRow}>
        <Pressable
          onPress={() => {
            onApply({ status: 'all', role: '' });
            onClose();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.secondarySheetBtn, pressed && styles.pressed]}>
          <Text style={styles.secondarySheetBtnText}>Reset</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            onApply({ status: draftStatus, role: draftRole });
            onClose();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primarySheetBtnFlex, pressed && styles.pressed]}>
          <Text style={styles.primarySheetBtnText}>Apply</Text>
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Simulate Staff Sign-In Sheet (Local)                   */
/* -------------------------------------------------------------------------- */

export function SimulateStaffSignInModal({
  visible,
  invitations,
  memberships,
  onSelectInvitation,
  onSelectMembership,
  onClose,
}: {
  visible: boolean;
  invitations: readonly StaffInvitation[];
  memberships: readonly StaffMembership[];
  onSelectInvitation: (invitation: StaffInvitation, email: string) => void;
  onSelectMembership: (membership: StaffMembership) => void;
  onClose: () => void;
}) {
  if (!visible) return null;

  return (
    <SimulateStaffSignInContent
      invitations={invitations}
      memberships={memberships}
      onSelectInvitation={onSelectInvitation}
      onSelectMembership={onSelectMembership}
      onClose={onClose}
    />
  );
}

function SimulateStaffSignInContent({
  invitations,
  memberships,
  onSelectInvitation,
  onSelectMembership,
  onClose,
}: {
  invitations: readonly StaffInvitation[];
  memberships: readonly StaffMembership[];
  onSelectInvitation: (invitation: StaffInvitation, email: string) => void;
  onSelectMembership: (membership: StaffMembership) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [emailInput, setEmailInput] = useState('');
  const [lookupError, setLookupError] = useState('');

  const activeMemberships = memberships.filter((m) => m.status === 'active');

  const handleContinueWithEmail = () => {
    const normalized = normalizeEmail(emailInput);
    if (!normalized) {
      setLookupError('Enter a Google email address to test locally.');
      return;
    }

    const matchingMembership = activeMemberships.find(
      (m) => m.normalizedEmail === normalized
    );
    if (matchingMembership) {
      onClose();
      onSelectMembership(matchingMembership);
      return;
    }

    const matchingInvitations = invitations.filter(
      (inv) => inv.normalizedEmail === normalized
    );
    const pendingInv = matchingInvitations.find(
      (inv) => getEffectiveInvitationStatus(inv) === 'pending'
    );
    const chosen = pendingInv ?? matchingInvitations[0];
    if (chosen) {
      onClose();
      onSelectInvitation(chosen, normalized);
      return;
    }

    setLookupError('No local invitation or active staff account matches this email.');
  };

  return (
    <SheetOverlayModal
      visible
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close Simulate Staff Sign-In sheet"
      sheetStyle={[
        styles.blueSheet,
        {
          maxHeight: Math.max(420, Math.round(height * 0.84)),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 8,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.sheetHeader}>
        <View style={styles.permHeaderText}>
          <Text style={styles.sheetTitle}>Simulate Staff Sign-In</Text>
          <Text style={styles.permHeaderSub}>
            Local preview only · no real Google login change
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Simulate Staff Sign-In"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.simInputWrap}>
        <View style={styles.simEmailBox}>
          <Mail size={17} color="#64748B" strokeWidth={1.9} />
          <TextInput
            value={emailInput}
            onChangeText={(text) => {
              setEmailInput(text);
              if (lookupError) setLookupError('');
            }}
            placeholder="staff@gmail.com"
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            style={styles.simEmailInput}
          />
        </View>
        {lookupError ? <Text style={styles.simErrorText}>{lookupError}</Text> : null}
        <Pressable
          onPress={handleContinueWithEmail}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primarySheetBtnNoMargin, pressed && styles.pressed]}>
          <Text style={styles.primarySheetBtnText}>Continue with Simulated Email</Text>
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.simList}>
        {activeMemberships.length > 0 ? (
          <View style={styles.simSection}>
            <Text style={styles.filterSectionLabel}>Active Staff Accounts</Text>
            {activeMemberships.map((m) => (
              <Pressable
                key={m.id}
                onPress={() => {
                  onClose();
                  onSelectMembership(m);
                }}
                style={({ pressed }) => [styles.simCard, pressed && styles.pressed]}>
                <View style={styles.simCardText}>
                  <Text style={styles.simCardTitle} numberOfLines={1}>
                    {m.email}
                  </Text>
                  <Text style={styles.simCardSub}>
                    {`${m.roleName} · ${m.staffType === 'admin' ? 'Admin' : 'Service'}`}
                  </Text>
                </View>
                <View style={[styles.simStatusBadge, { backgroundColor: '#ECFDF5' }]}>
                  <Text style={[styles.simStatusText, { color: '#15803D' }]}>Active</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {invitations.length > 0 ? (
          <View style={styles.simSection}>
            <Text style={styles.filterSectionLabel}>Local Invitations</Text>
            {invitations.map((inv) => {
              const effStatus = getEffectiveInvitationStatus(inv);
              const badge = getInvitationStatusDisplay(effStatus);
              return (
                <Pressable
                  key={inv.id}
                  onPress={() => {
                    onClose();
                    onSelectInvitation(inv, inv.email);
                  }}
                  style={({ pressed }) => [styles.simCard, pressed && styles.pressed]}>
                  <View style={styles.simCardText}>
                    <Text style={styles.simCardTitle} numberOfLines={1}>
                      {inv.fullName}
                    </Text>
                    <Text style={styles.simCardSub} numberOfLines={1}>
                      {`${inv.email} · ${inv.customRole || inv.roleName}`}
                    </Text>
                  </View>
                  <View style={[styles.simStatusBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.simStatusText, { color: badge.text }]}>
                      {badge.label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {activeMemberships.length === 0 && invitations.length === 0 ? (
          <Text style={styles.simEmptyText}>
            Invite a staff member first to simulate their onboarding or preview their view.
          </Text>
        ) : null}
      </ScrollView>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Remove Staff Confirmation                          */
/* -------------------------------------------------------------------------- */

export function RemoveStaffModal({
  visible,
  staffName,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  staffName: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityLabel="Cancel remove staff"
        />
        <View style={styles.modalCard} accessibilityRole="alert">
          <Text style={styles.modalTitle}>Remove {staffName}?</Text>
          <Text style={styles.modalMessage}>
            Access to assigned properties and any pending invitations will be revoked immediately. Their staff record and all historical collections or expenses will be preserved.
          </Text>
          <View style={styles.modalActions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.modalCancelBtn, pressed && styles.pressed]}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              style={({ pressed }) => [styles.modalDangerBtn, pressed && styles.pressed]}>
              <Text style={styles.modalDangerText}>Revoke Access</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  blueSheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 68,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    marginBottom: 18,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sheetDivider: {
    height: 1,
    backgroundColor: '#D6E4FB',
    marginHorizontal: -20,
    marginBottom: 6,
  },
  roleList: {
    paddingVertical: 4,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    minHeight: 62,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D6E4FB',
  },
  roleTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  roleTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roleLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.light.text,
  },
  roleLabelSelected: {
    fontWeight: '700',
    color: Colors.light.primary,
  },
  customRoleBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: '#DBEAFE',
  },
  customRoleBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  roleDescription: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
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
  accessList: {
    gap: 6,
    paddingTop: 4,
  },
  accessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  accessIconBlue: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F5F9FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  accessIconGreen: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  accessTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  accessTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  accessSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  permHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  permHeaderSub: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  permMetaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
  },
  permMetaText: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
    flex: 1,
  },
  resetDefaultBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#DBEAFE',
  },
  resetDefaultText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  permList: {
    paddingVertical: 8,
    gap: 14,
  },
  permGroup: {
    gap: 6,
  },
  permGroupTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.light.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 4,
  },
  permGroupCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D6E4FB',
    paddingHorizontal: 14,
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 11,
  },
  permRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  permTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  permTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  permSubtitle: {
    fontSize: 12,
    lineHeight: 16.5,
    color: Colors.light.textSecondary,
  },
  primarySheetBtn: {
    marginTop: 14,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySheetBtnNoMargin: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySheetBtnFlex: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySheetBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  secondarySheetBtn: {
    minWidth: 110,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondarySheetBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  filterSection: {
    gap: 10,
    marginBottom: 16,
  },
  filterSectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  filterOptionWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    backgroundColor: Colors.light.surface,
  },
  filterChipActive: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.text,
  },
  filterChipTextActive: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  simulateRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 14,
  },
  simulateRowTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  filterFooterRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 6,
  },
  simInputWrap: {
    gap: 10,
    marginBottom: 14,
  },
  simEmailBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
  },
  simEmailInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  simErrorText: {
    fontSize: 12.5,
    color: '#B91C1C',
  },
  simList: {
    gap: 14,
    paddingBottom: 6,
  },
  simSection: {
    gap: 8,
  },
  simCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D6E4FB',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  simCardText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  simCardTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  simCardSub: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  simStatusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  simStatusText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  simEmptyText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingVertical: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.modal,
    padding: Spacing.four,
    gap: Spacing.two + 4,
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
  modalTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalMessage: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  modalCancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  modalDangerBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDangerText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
