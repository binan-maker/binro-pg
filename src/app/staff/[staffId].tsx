import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Eye,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  ReceiptText,
  RefreshCw,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  Linking,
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
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  AppPermissionsSheet,
  ManageAccessSheet,
  RemoveStaffModal,
} from '@/components/staff/staff-sheets';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  computeStaffMoneyHandled,
  formatStaffDisplayPhone,
  formatStaffWorksInLabel,
  getDefaultPermissionsForRole,
  getEffectiveInvitationStatus,
  getInvitationStatusDisplay,
  getStaffPermissions,
  getStaffRoleLabel,
  getStaffStatusDisplay,
  hasValidPhone,
  normalizeStaffStatus,
  normalizeStaffType,
} from '@/lib/staff';
import { formatINR, formatShortDate } from '@/utils/finance';
import { sanitizePhoneForDial, sanitizePhoneForWhatsApp } from '@/utils/tenant-details';

export default function StaffDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ staffId?: string }>();
  const staffId = typeof params.staffId === 'string' ? params.staffId.trim() : '';

  const {
    properties,
    staff,
    staffInvitations,
    staffMemberships,
    customStaffRoles,
    financialRecords,
    resendStaffInvitation,
    revokeStaffInvitation,
    updateStaffPermissions,
    removeStaff,
    startStaffSimulation,
  } = usePropertySelection();

  const member = useMemo(
    () => (staffId ? staff.find((item) => item.id === staffId) ?? null : null),
    [staffId, staff]
  );

  const linkedInvitation = useMemo(() => {
    if (!member) return null;
    if (member.invitationId) {
      const byId = staffInvitations.find((inv) => inv.id === member.invitationId);
      if (byId) return byId;
    }
    return staffInvitations.find((inv) => inv.staffMemberId === member.id) ?? null;
  }, [member, staffInvitations]);

  const linkedMembership = useMemo(() => {
    if (!member) return null;
    return staffMemberships.find((m) => m.staffMemberId === member.id) ?? null;
  }, [member, staffMemberships]);

  const [manageAccessOpen, setManageAccessOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const moneyHandled = useMemo(
    () =>
      member
        ? computeStaffMoneyHandled(member, financialRecords)
        : { collectedRupees: 0, spentRupees: 0, transactions: [] },
    [member, financialRecords]
  );

  const handleCall = useCallback(async () => {
    if (!member) return;
    const dialNumber = sanitizePhoneForDial(member.phone);
    if (!dialNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: `Add a valid mobile number for ${member.name} to make a call.`,
      });
      return;
    }
    try {
      await Linking.openURL(`tel:${dialNumber}`);
    } catch {
      setNotice({
        title: 'Cannot Place Call',
        message: 'Your device could not open the phone dialer.',
      });
    }
  }, [member]);

  const handleWhatsApp = useCallback(async () => {
    if (!member) return;
    const waNumber = sanitizePhoneForWhatsApp(member.whatsappNumber || member.phone);
    if (!waNumber) {
      setNotice({
        title: 'WhatsApp Number Unavailable',
        message: `Add a valid WhatsApp or mobile number for ${member.name} to open WhatsApp.`,
      });
      return;
    }
    try {
      await Linking.openURL(`https://wa.me/${waNumber}`);
    } catch {
      setNotice({
        title: 'Cannot Open WhatsApp',
        message: 'Make sure WhatsApp is installed on this device and try again.',
      });
    }
  }, [member]);

  const handleConfirmRemove = () => {
    if (!member) return;
    setRemoveConfirmOpen(false);
    const result = removeStaff(member.id);
    if (result.ok) {
      setNotice({
        title: 'Access Revoked',
        message: `${member.name}'s access has been revoked. Their record and historical transactions remain preserved.`,
      });
      return;
    }
    setNotice({ title: 'Could Not Remove Staff', message: result.message });
  };

  const handleResendInvitation = () => {
    if (!linkedInvitation) return;
    const res = resendStaffInvitation(linkedInvitation.id);
    if (!res.ok) {
      setNotice({ title: 'Could Not Resend', message: res.message });
      return;
    }
    setNotice({
      title: 'Invitation Renewed (Local)',
      message: `The local invitation for ${linkedInvitation.email} is now Pending for another 7 days. Real email delivery will be connected later.`,
    });
  };

  const handleRevokeInvitation = () => {
    if (!linkedInvitation) return;
    const res = revokeStaffInvitation(linkedInvitation.id);
    if (!res.ok) {
      setNotice({ title: 'Could Not Revoke', message: res.message });
      return;
    }
    setNotice({
      title: 'Invitation Revoked',
      message: `The pending invitation for ${linkedInvitation.email} has been revoked.`,
    });
  };

  if (!member) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="staffDetailEmptyBgGrad" />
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
            <Text style={styles.headerTitle}>Staff Details</Text>
          </View>
        </View>
        <View style={styles.missingWrap}>
          <Text style={styles.missingTitle}>Staff member not found</Text>
          <Text style={styles.missingText}>
            This staff record may have been removed.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const staffType = normalizeStaffType(member);
  const rawStatus = normalizeStaffStatus(member);
  const effectiveInvitationStatus = linkedInvitation
    ? getEffectiveInvitationStatus(linkedInvitation)
    : null;
  const effectiveStatus =
    rawStatus === 'pending_invitation' && effectiveInvitationStatus === 'expired'
      ? 'expired'
      : rawStatus;
  const statusDisplay = getStaffStatusDisplay(effectiveStatus);
  const roleLabel = getStaffRoleLabel(member);
  const canCall = hasValidPhone(member.phone);
  const canWhatsApp = hasValidPhone(member.whatsappNumber || member.phone);
  const displayPhone = canCall ? formatStaffDisplayPhone(member.phone) : '';
  const displayWhatsApp = canWhatsApp
    ? formatStaffDisplayPhone(member.whatsappNumber || member.phone)
    : '';
  const hasEmail = Boolean(member.email && member.email.trim());
  const worksInLabel = formatStaffWorksInLabel(member, properties);
  const salaryValue =
    typeof member.monthlySalary === 'number' && Number.isFinite(member.monthlySalary)
      ? member.monthlySalary
      : 0;
  const formattedSalary = formatINR(salaryValue).replace(/^₹/, '₹ ');
  const isRemoved = effectiveStatus === 'removed';
  const showInvitationCard =
    Boolean(linkedInvitation) && effectiveInvitationStatus !== 'accepted';
  const invBadge = effectiveInvitationStatus
    ? getInvitationStatusDisplay(effectiveInvitationStatus)
    : null;
  const roleDefaultPermissions = getDefaultPermissionsForRole(
    member.roleId || member.role,
    staffType,
    customStaffRoles
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="staffDetailBgGrad" />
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
          <Text style={styles.headerTitle}>Staff Details</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.inner}>
          {/* Top Profile Card matching image_1d72de29.png */}
          <View style={styles.profileCard}>
            <View style={styles.profileTopRow}>
              <TenantAvatar
                name={member.name}
                avatarUri={member.avatarUri}
                size={68}
              />

              <View style={styles.profileIdentity}>
                <View style={styles.nameEditRow}>
                  <Text style={styles.profileName} numberOfLines={1}>
                    {member.name}
                  </Text>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/staff/add-staff',
                        params: { staffId: member.id },
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Edit staff member"
                    style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
                    <Pencil size={13} color={Colors.light.primary} strokeWidth={2.1} />
                    <Text style={styles.editBtnText}>Edit</Text>
                  </Pressable>
                </View>

                <View style={styles.metaRow}>
                  {hasEmail ? (
                    <View style={styles.phoneChip}>
                      <View style={styles.miniPhoneCircle}>
                        <Mail size={11} color={Colors.light.primary} strokeWidth={2.2} />
                      </View>
                      <Text style={styles.metaPhone} numberOfLines={1}>
                        {member.email}
                      </Text>
                    </View>
                  ) : displayPhone ? (
                    <View style={styles.phoneChip}>
                      <View style={styles.miniPhoneCircle}>
                        <Phone size={11} color={Colors.light.primary} strokeWidth={2.2} />
                      </View>
                      <Text style={styles.metaPhone} numberOfLines={1}>
                        {displayPhone}
                      </Text>
                    </View>
                  ) : null}
                  <Text style={styles.metaRole} numberOfLines={1}>
                    {roleLabel}
                  </Text>
                </View>
              </View>
            </View>

            {canCall || canWhatsApp ? (
              <>
                <View style={styles.cardDivider} />
                <View style={styles.contactButtonsRow}>
                  {canCall ? (
                    <Pressable
                      onPress={() => void handleCall()}
                      accessibilityRole="button"
                      accessibilityLabel={`Call ${member.name}`}
                      style={({ pressed }) => [styles.contactBtn, pressed && styles.pressed]}>
                      <View style={styles.contactCallIconWrap}>
                        <Phone size={15} color={Colors.light.primary} strokeWidth={2.1} />
                      </View>
                      <Text style={styles.contactBtnText}>Call</Text>
                    </Pressable>
                  ) : null}

                  {canWhatsApp ? (
                    <Pressable
                      onPress={() => void handleWhatsApp()}
                      accessibilityRole="button"
                      accessibilityLabel={`WhatsApp ${member.name}`}
                      style={({ pressed }) => [styles.contactBtn, pressed && styles.pressed]}>
                      <WhatsAppLogo size={22} bubbleColor="#22C55E" />
                      <Text style={styles.contactBtnText}>WhatsApp</Text>
                    </Pressable>
                  ) : null}
                </View>
              </>
            ) : null}

            {linkedMembership?.status === 'active' && !isRemoved ? (
              <Pressable
                onPress={() => {
                  if (startStaffSimulation(linkedMembership.id)) {
                    router.replace('/(tabs)');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="Preview Staff View"
                style={({ pressed }) => [styles.previewViewBtn, pressed && styles.pressed]}>
                <Eye size={15} color={Colors.light.primary} strokeWidth={2.1} />
                <Text style={styles.previewViewBtnText}>Preview Staff View</Text>
              </Pressable>
            ) : null}
          </View>

          {/* Legacy email setup notice */}
          {!hasEmail && member.requiresEmailSetup ? (
            <View style={styles.legacyNoticeCard}>
              <Text style={styles.legacyNoticeTitle}>Email Setup Needed</Text>
              <Text style={styles.legacyNoticeText}>
                This older staff record does not have a Google email address yet. Edit the profile to add one for login access.
              </Text>
            </View>
          ) : null}

          {/* Invitation Lifecycle Card (when not yet accepted) */}
          {showInvitationCard && linkedInvitation && invBadge ? (
            <View style={styles.section}>
              <Text style={styles.sectionHeading}>Invitation</Text>
              <View style={styles.invitationCard}>
                <View style={styles.invHeaderRow}>
                  <View style={styles.invTextWrap}>
                    <Text style={styles.invEmail} numberOfLines={1}>
                      {linkedInvitation.email}
                    </Text>
                    <Text style={styles.invSubText}>
                      Saved locally · email delivery not connected
                    </Text>
                  </View>
                  <View style={[styles.invBadge, { backgroundColor: invBadge.bg }]}>
                    <Text style={[styles.invBadgeText, { color: invBadge.text }]}>
                      {invBadge.label}
                    </Text>
                  </View>
                </View>

                <View style={styles.invActionsRow}>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/staff/invitation',
                        params: {
                          invitationId: linkedInvitation.id,
                          email: linkedInvitation.email,
                        },
                      })
                    }
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.invActionBtn, pressed && styles.pressed]}>
                    <Eye size={14} color={Colors.light.primary} strokeWidth={2.1} />
                    <Text style={styles.invActionText}>Preview</Text>
                  </Pressable>

                  <Pressable
                    onPress={handleResendInvitation}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.invActionBtn, pressed && styles.pressed]}>
                    <RefreshCw size={14} color={Colors.light.primary} strokeWidth={2.1} />
                    <Text style={styles.invActionText}>Resend</Text>
                  </Pressable>

                  {effectiveInvitationStatus === 'pending' ? (
                    <Pressable
                      onPress={handleRevokeInvitation}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.invRevokeBtn, pressed && styles.pressed]}>
                      <Ban size={14} color="#DC2626" strokeWidth={2.1} />
                      <Text style={styles.invRevokeText}>Revoke</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          ) : null}

          {/* Staff Details Info Card */}
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Staff Details</Text>
            <View style={styles.detailsCard}>
              <DetailRow
                label="Staff Type"
                value={staffType === 'admin' ? 'Admin Staff' : 'Service Staff'}
              />
              <DetailRow label="Role" value={roleLabel} />
              <DetailRow
                label="Email Address"
                value={hasEmail ? member.email! : 'Not added'}
              />
              <DetailRow label="Monthly Salary" value={formattedSalary} tabular />
              {displayPhone ? (
                <DetailRow label="Phone" value={displayPhone} tabular />
              ) : null}
              {displayWhatsApp ? (
                <DetailRow label="WhatsApp" value={displayWhatsApp} tabular />
              ) : null}
              <DetailRow label="Works In" value={worksInLabel} />
              <DetailRow label="Status" value={statusDisplay.label} last />
            </View>
          </View>

          {/* Money Handled Section */}
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Money Handled</Text>
            <View style={styles.moneyRow}>
              <View style={styles.moneyCard}>
                <View style={styles.collectedIconCircle}>
                  <ArrowDown size={20} color="#16A34A" strokeWidth={2.2} />
                </View>
                <View style={styles.moneyTextWrap}>
                  <Text style={styles.moneyLabel}>Collected</Text>
                  <Text style={styles.collectedValue}>
                    {formatINR(moneyHandled.collectedRupees)}
                  </Text>
                </View>
              </View>

              <View style={styles.moneyCard}>
                <View style={styles.spentIconCircle}>
                  <ArrowUp size={20} color="#DC2626" strokeWidth={2.2} />
                </View>
                <View style={styles.moneyTextWrap}>
                  <Text style={styles.moneyLabel}>Spent</Text>
                  <Text style={styles.spentValue}>
                    {formatINR(moneyHandled.spentRupees)}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Transactions Section */}
          <View style={styles.section}>
            <Text style={styles.sectionHeading}>Transactions</Text>
            {moneyHandled.transactions.length > 0 ? (
              <View style={styles.transactionsListCard}>
                {moneyHandled.transactions.map((tx, index) => {
                  const isCollection = tx.type === 'collection';
                  const isLast = index === moneyHandled.transactions.length - 1;
                  return (
                    <View
                      key={tx.id}
                      style={[styles.txRow, !isLast && styles.txRowBorder]}>
                      <View
                        style={[
                          styles.txIconWrap,
                          isCollection ? styles.txIconGreen : styles.txIconRed,
                        ]}>
                        {isCollection ? (
                          <ArrowDown size={15} color="#16A34A" strokeWidth={2.2} />
                        ) : (
                          <ArrowUp size={15} color="#DC2626" strokeWidth={2.2} />
                        )}
                      </View>
                      <View style={styles.txInfo}>
                        <Text style={styles.txTitle} numberOfLines={1}>
                          {tx.description || (isCollection ? 'Collection' : 'Expense')}
                        </Text>
                        <Text style={styles.txDate}>
                          {tx.recordedAt ? formatShortDate(tx.recordedAt) : 'Recorded'}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.txAmount,
                          isCollection ? styles.txAmountGreen : styles.txAmountRed,
                        ]}>
                        {`${isCollection ? '+' : '-'}${formatINR(tx.amount)}`}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyTxCard}>
                <ReceiptText size={32} color="#CBD5E1" strokeWidth={1.7} />
                <Text style={styles.emptyTxText}>
                  No collections or expenses by this staff member yet.
                </Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* Pinned Bottom Action Bar matching image_1d72de29.png */}
      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, Spacing.three) },
        ]}>
        <View style={styles.footerInner}>
          <Pressable
            onPress={() => setRemoveConfirmOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${member.name}`}
            style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}>
            <Trash2 size={18} color="#DC2626" strokeWidth={1.9} />
            <Text style={styles.removeBtnText}>Remove</Text>
          </Pressable>

          <Pressable
            onPress={() => setManageAccessOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Manage Access"
            style={({ pressed }) => [styles.manageAccessBtn, pressed && styles.pressed]}>
            <KeyRound size={18} color={Colors.light.surface} strokeWidth={2} />
            <Text style={styles.manageAccessText}>Manage Access</Text>
          </Pressable>
        </View>
      </View>

      <ManageAccessSheet
        visible={manageAccessOpen}
        onPressPropertyAccess={() =>
          router.push({
            pathname: '/staff/property-access',
            params: { staffId: member.id },
          })
        }
        onPressAppPermissions={() => setPermissionsOpen(true)}
        onClose={() => setManageAccessOpen(false)}
      />

      <AppPermissionsSheet
        visible={permissionsOpen}
        staffName={member.name}
        roleLabel={roleLabel}
        initialPermissions={getStaffPermissions(member)}
        defaultPermissions={roleDefaultPermissions}
        onSave={(nextPermissions) => {
          updateStaffPermissions(member.id, nextPermissions);
        }}
        onClose={() => setPermissionsOpen(false)}
      />

      <RemoveStaffModal
        visible={removeConfirmOpen}
        staffName={member.name}
        onConfirm={handleConfirmRemove}
        onCancel={() => setRemoveConfirmOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

function DetailRow({
  label,
  value,
  tabular = false,
  last = false,
}: {
  label: string;
  value: string;
  tabular?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailRowSpacing]}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text
        style={[styles.detailValue, tabular && styles.tabular]}
        numberOfLines={1}>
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
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 20,
  },
  profileCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 16,
  },
  profileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  profileIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  nameEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  profileName: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#EAF2FF',
  },
  editBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniPhoneCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaPhone: {
    fontSize: 13.5,
    color: '#475569',
    fontVariant: ['tabular-nums'],
  },
  metaRole: {
    fontSize: 13.5,
    color: '#64748B',
    fontWeight: '500',
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#EEF2F7',
    marginHorizontal: -16,
  },
  contactButtonsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  contactBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  contactCallIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  previewViewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: '#EAF2FF',
  },
  previewViewBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  legacyNoticeCard: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    gap: 4,
  },
  legacyNoticeTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#92400E',
  },
  legacyNoticeText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#92400E',
  },
  invitationCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 14,
  },
  invHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  invTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  invEmail: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  invSubText: {
    fontSize: 12,
    color: '#64748B',
  },
  invBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  invBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  invActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  invActionBtn: {
    flex: 1,
    minWidth: 90,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    backgroundColor: '#F8FBFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  invActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  invRevokeBtn: {
    flex: 1,
    minWidth: 90,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  invRevokeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#DC2626',
  },
  section: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
  },
  detailsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  detailRowSpacing: {
    marginBottom: 16,
  },
  detailLabel: {
    fontSize: 14.5,
    color: '#64748B',
  },
  detailValue: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  moneyRow: {
    flexDirection: 'row',
    gap: 12,
  },
  moneyCard: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  collectedIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  spentIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  moneyTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  moneyLabel: {
    fontSize: 13,
    color: '#64748B',
  },
  collectedValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#16A34A',
    fontVariant: ['tabular-nums'],
  },
  spentValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#DC2626',
    fontVariant: ['tabular-nums'],
  },
  emptyTxCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyTxText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: '#64748B',
    textAlign: 'center',
  },
  transactionsListCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  txRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  txIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txIconGreen: {
    backgroundColor: '#ECFDF5',
  },
  txIconRed: {
    backgroundColor: '#FEF2F2',
  },
  txInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  txTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  txDate: {
    fontSize: 12,
    color: '#64748B',
  },
  txAmount: {
    fontSize: 14.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  txAmountGreen: {
    color: '#16A34A',
  },
  txAmountRed: {
    color: '#DC2626',
  },
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  removeBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  removeBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: '#DC2626',
  },
  manageAccessBtn: {
    flex: 1.1,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  manageAccessText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: 6,
  },
  missingTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
});
