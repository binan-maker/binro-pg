import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Mail,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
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
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import {
  formatPropertyNamesList,
  getEffectiveInvitationStatus,
  getInvitationStatusDisplay,
  normalizeEmail,
} from '@/lib/staff';
import type { StaffMembership } from '@/types/home';

export default function StaffInvitationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    invitationId?: string;
    email?: string;
  }>();

  const {
    properties,
    staffInvitations,
    acceptStaffInvitation,
    declineStaffInvitation,
    startStaffSimulation,
  } = usePropertySelection();

  const invitationId =
    typeof params.invitationId === 'string' ? params.invitationId.trim() : '';
  const initialEmail =
    (typeof params.email === 'string' ? params.email.trim() : '') ||
    user?.email?.trim() ||
    '';

  const invitation = useMemo(
    () => staffInvitations.find((inv) => inv.id === invitationId) ?? null,
    [staffInvitations, invitationId]
  );

  const [simulatedEmail, setSimulatedEmail] = useState(initialEmail);
  const [acceptedMembership, setAcceptedMembership] =
    useState<StaffMembership | null>(null);
  const [declinedDone, setDeclinedDone] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  if (!invitation) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="staffInviteEmptyBgGrad" />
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
            <Text style={styles.headerTitle}>Staff Invitation</Text>
          </View>
        </View>
        <View style={styles.centerWrap}>
          <AlertCircle size={40} color="#94A3B8" strokeWidth={1.8} />
          <Text style={styles.centerTitle}>Invitation not found</Text>
          <Text style={styles.centerText}>
            This local invitation record is unavailable or may have been removed.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const effectiveStatus = getEffectiveInvitationStatus(invitation);
  const badge = getInvitationStatusDisplay(effectiveStatus);
  const propertyNames = formatPropertyNamesList(
    invitation.propertyIds,
    invitation.allPropertiesAccess,
    properties
  );
  const roleLabel = invitation.customRole || invitation.roleName;
  const emailMatches =
    normalizeEmail(simulatedEmail) === invitation.normalizedEmail;

  const handleAccept = () => {
    Keyboard.dismiss();
    const res = acceptStaffInvitation({
      invitationId: invitation.id,
      authenticatedEmail: simulatedEmail,
      authenticatedUserId: `sim-${invitation.staffMemberId}`,
    });
    if (!res.ok) {
      setNotice({
        title: 'Cannot Accept Invitation',
        message: res.message,
      });
      return;
    }
    setAcceptedMembership(res.data.membership);
  };

  const handleDecline = () => {
    Keyboard.dismiss();
    const res = declineStaffInvitation({
      invitationId: invitation.id,
      authenticatedEmail: simulatedEmail,
    });
    if (!res.ok) {
      setNotice({
        title: 'Cannot Decline Invitation',
        message: res.message,
      });
      return;
    }
    setDeclinedDone(true);
  };

  if (acceptedMembership) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="staffInviteAcceptedBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Text style={styles.headerTitle}>Welcome to BinRo PG</Text>
          </View>
        </View>

        <View style={styles.centerWrap}>
          <View style={styles.successCircle}>
            <CheckCircle2 size={46} color="#16A34A" strokeWidth={2} />
          </View>
          <Text style={styles.successTitle}>{"You're all set!"}</Text>
          <Text style={styles.successSubtitle}>
            Your staff account is ready.
          </Text>
          <View style={styles.summaryCardCompact}>
            <InfoRow label="Role" value={acceptedMembership.roleName} />
            <InfoRow
              label="Staff Type"
              value={
                acceptedMembership.staffType === 'admin'
                  ? 'Admin Staff'
                  : 'Service Staff'
              }
            />
            <InfoRow label="Properties" value={propertyNames} last />
          </View>

          <View style={styles.fullWidthActions}>
            <Pressable
              onPress={() => {
                startStaffSimulation(acceptedMembership.id);
                router.replace('/(tabs)');
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Text style={styles.primaryBtnText}>Open Staff Home Screen</Text>
            </Pressable>

            <Pressable
              onPress={() => router.replace('/staff')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.secondaryBtnText}>Back to Manage Staff</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (declinedDone) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="staffInviteDeclinedBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.replace('/staff')}
              hitSlop={10}
              accessibilityRole="button"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle}>Invitation Declined</Text>
          </View>
        </View>
        <View style={styles.centerWrap}>
          <View style={styles.declinedCircle}>
            <XCircle size={44} color="#DC2626" strokeWidth={2} />
          </View>
          <Text style={styles.successTitle}>Invitation Declined</Text>
          <Text style={styles.successSubtitle}>
            No property access was granted for {invitation.email}.
          </Text>
          <View style={styles.fullWidthActions}>
            <Pressable
              onPress={() => router.replace('/staff')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Text style={styles.primaryBtnText}>Back to Manage Staff</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="staffInviteBgGrad" />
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
          <Text style={styles.headerTitle}>Staff Invitation</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, Spacing.four) + 12 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          {/* Hero */}
          <View style={styles.heroCard}>
            <View style={styles.heroIcon}>
              <Building2 size={30} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <Text style={styles.heroTitle}>{"You're Invited to Join BinRo PG"}</Text>
            <Text style={styles.heroSubtitle}>
              {invitation.ownerName} invited you to join {propertyNames} as {roleLabel}.
            </Text>
            <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
              <Text style={[styles.statusBadgeText, { color: badge.text }]}>
                {badge.label}
              </Text>
            </View>
          </View>

          {/* Invitation Summary */}
          <View style={styles.detailsCard}>
            <InfoRow label="Staff Name" value={invitation.fullName} />
            <InfoRow label="Invited Email" value={invitation.email} />
            <InfoRow label="Invited By" value={invitation.ownerName} />
            <InfoRow
              label="Staff Type"
              value={
                invitation.staffType === 'admin' ? 'Admin Staff' : 'Service Staff'
              }
            />
            <InfoRow label="Role" value={roleLabel} />
            <InfoRow label="Assigned Properties" value={propertyNames} last />
          </View>

          {/* State banner when non-pending */}
          {effectiveStatus !== 'pending' ? (
            <View style={styles.stateNotice}>
              {effectiveStatus === 'accepted' ? (
                <ShieldCheck size={20} color="#15803D" strokeWidth={2} />
              ) : effectiveStatus === 'expired' ? (
                <Clock size={20} color="#475569" strokeWidth={2} />
              ) : (
                <Ban size={20} color="#B91C1C" strokeWidth={2} />
              )}
              <Text style={styles.stateNoticeText}>
                {effectiveStatus === 'accepted'
                  ? 'This invitation has already been accepted.'
                  : effectiveStatus === 'expired'
                    ? 'This invitation has expired. Ask the property owner to resend it.'
                    : effectiveStatus === 'revoked'
                      ? 'This invitation has been revoked by the property owner.'
                      : 'This invitation was declined and no property access was granted.'}
              </Text>
            </View>
          ) : (
            <View style={styles.simCard}>
              <Text style={styles.simLabel}>
                Simulated Google Account Email
              </Text>
              <Text style={styles.simHelper}>
                In production this comes from Continue with Google. Change it to test wrong-email protection.
              </Text>
              <View style={styles.emailInputBox}>
                <Mail size={18} color="#64748B" strokeWidth={1.9} />
                <TextInput
                  value={simulatedEmail}
                  onChangeText={setSimulatedEmail}
                  placeholder="Enter email to simulate login"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoCorrect={false}
                  style={styles.emailInput}
                />
              </View>
              {!emailMatches && simulatedEmail.trim().length > 0 ? (
                <Text style={styles.mismatchText}>
                  {`Does not match invited email (${invitation.email}). Acceptance will be blocked.`}
                </Text>
              ) : null}
            </View>
          )}

          {/* Action Buttons */}
          {effectiveStatus === 'pending' ? (
            <View style={styles.actionsWrap}>
              <Pressable
                onPress={handleAccept}
                accessibilityRole="button"
                accessibilityLabel="Accept Invitation"
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
                <Text style={styles.primaryBtnText}>Accept Invitation</Text>
              </Pressable>

              <Pressable
                onPress={handleDecline}
                accessibilityRole="button"
                accessibilityLabel="Decline Invitation"
                style={({ pressed }) => [styles.declineBtn, pressed && styles.pressed]}>
                <Text style={styles.declineBtnText}>Decline Invitation</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => router.replace('/staff')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.secondaryBtnText}>Back to Manage Staff</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

function InfoRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.infoRow, !last && styles.infoRowSpacing]}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={2}>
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
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 16,
  },
  heroCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  heroIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
    marginTop: 2,
  },
  statusBadgeText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  detailsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
  },
  summaryCardCompact: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    marginTop: 6,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  infoRowSpacing: {
    marginBottom: 14,
  },
  infoLabel: {
    fontSize: 13.5,
    color: '#64748B',
  },
  infoValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  stateNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 14,
  },
  stateNoticeText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.text,
  },
  simCard: {
    backgroundColor: '#EAF2FF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    padding: 16,
    gap: 8,
  },
  simLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  simHelper: {
    fontSize: 12,
    lineHeight: 17,
    color: '#334155',
  },
  emailInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C9DBF8',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    marginTop: 2,
  },
  emailInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  mismatchText: {
    fontSize: 12,
    lineHeight: 17,
    color: '#B91C1C',
    fontWeight: '500',
  },
  actionsWrap: {
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  declineBtn: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  declineBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: '#DC2626',
  },
  secondaryBtn: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  secondaryBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  centerWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: 12,
    backgroundColor: 'transparent',
  },
  centerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  centerText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  successCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  declinedCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  successSubtitle: {
    fontSize: 14.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  fullWidthActions: {
    width: '100%',
    maxWidth: 360,
    gap: 10,
    marginTop: 10,
  },
  pressed: {
    opacity: 0.72,
  },
});
