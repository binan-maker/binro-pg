import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Clock,
  Headphones,
  Mail,
  Pencil,
  Phone,
  Settings,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  SettingsMenuList,
  type SettingsMenuItem,
} from '@/components/settings/settings-menu-list';
import {
  openSupportEmail,
  openSupportPhoneCall,
  openSupportWhatsApp,
} from '@/components/settings/support-contact-actions';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import { resolveTenantAvatarUri } from '@/lib/tenant-image-storage';
import {
  BINRO_BRAND_NAME,
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
} from '@/lib/support-constants';
import BINRO_APP_ICON from '../../../assets/images/icon.png';

export default function ProfileScreen() {
  const router = useRouter();
  const {
    ownerDisplayId,
    authEmail,
    effectiveFullName,
    effectiveAvatarRef,
    tickets,
  } = useOwnerProfileSettings();
  const [contactError, setContactError] = useState<string | null>(null);
  const [failedAvatarUri, setFailedAvatarUri] = useState<string | null>(null);

  const resolvedAvatarUri = resolveTenantAvatarUri(effectiveAvatarRef);
  const showAvatarImage = Boolean(resolvedAvatarUri && failedAvatarUri !== resolvedAvatarUri);
  const openTicketsCount = tickets.filter(
    (t) => t.status === 'submitted' || t.status === 'in_review'
  ).length;
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const initials = effectiveFullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const items: readonly SettingsMenuItem[] = [
    {
      id: 'business-profile',
      title: 'Business Profile',
      subtitle: 'Business type, name and owner details',
      icon: Briefcase,
      onPress: () => router.push('/settings/business-profile'),
    },
    {
      id: 'security-and-activity',
      title: 'Security & Activity',
      subtitle: 'Account security, data removal and log out',
      icon: ShieldCheck,
      onPress: () => router.push('/settings/security-and-activity'),
    },
    {
      id: 'general-settings',
      title: 'General Settings',
      subtitle: 'Help & support, app preferences and policies',
      icon: Settings,
      onPress: () => router.push('/settings/general'),
    },
  ];

  const handleCall = () => {
    setContactError(null);
    void openSupportPhoneCall((msg) => setContactError(msg));
  };

  const handleWhatsApp = () => {
    setContactError(null);
    void openSupportWhatsApp(
      'Hi, I need help with my BinRo PG account.',
      (msg) => setContactError(msg)
    );
  };

  const handleEmail = () => {
    setContactError(null);
    void openSupportEmail((msg) => setContactError(msg));
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="profileBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.heroBand}>
          <View style={styles.heroInner}>
            <View style={styles.topBar}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <ChevronLeft size={23} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
              <Text style={styles.pageTitle} accessibilityRole="header">
                Profile
              </Text>
            </View>

            <View style={styles.identityRow}>
              <View style={styles.avatarRing}>
                {showAvatarImage && resolvedAvatarUri ? (
                  <Image
                    source={{ uri: resolvedAvatarUri }}
                    contentFit="cover"
                    onError={() => setFailedAvatarUri(resolvedAvatarUri)}
                    style={styles.avatarImg}
                  />
                ) : initials ? (
                  <Text style={styles.avatarInitials}>{initials}</Text>
                ) : (
                  <User size={30} color={Colors.light.primary} strokeWidth={1.8} />
                )}
              </View>

              <View style={styles.identityMeta}>
                <Text style={styles.ownerName} numberOfLines={1}>
                  {effectiveFullName}
                </Text>
                {authEmail ? (
                  <Text style={styles.ownerEmail} numberOfLines={1}>
                    {authEmail}
                  </Text>
                ) : null}
                <View style={styles.badgeRow}>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeText}>Admin</Text>
                  </View>
                  {ownerDisplayId ? (
                    <Text style={styles.ownerIdText}>ID : {ownerDisplayId}</Text>
                  ) : null}
                </View>
              </View>

              <Pressable
                onPress={() => router.push('/settings/edit-profile')}
                accessibilityRole="button"
                accessibilityLabel="Edit Profile"
                style={({ pressed }) => [styles.editPill, pressed && styles.pressed]}>
                <Pencil size={14} color={Colors.light.primary} strokeWidth={2.2} />
                <Text style={styles.editPillText}>Edit</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <View style={styles.bodyInner}>
            <SettingsMenuList items={items} variant="cards" />

            <View style={styles.supportSection}>
              <Text style={styles.sectionHeading}>Help & Support</Text>

              <View style={styles.supportCard}>
                <View style={styles.supportTopRow}>
                  <View style={styles.supportAvatar}>
                    <Headphones size={22} color={Colors.light.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.supportInfo}>
                    <Text style={styles.supportTitle}>{BINRO_SUPPORT_PHONE_DISPLAY}</Text>
                    <Text style={styles.supportSubtitle} numberOfLines={1}>
                      {BINRO_SUPPORT_EMAIL}
                    </Text>
                    <View style={styles.hoursRow}>
                      <Clock size={12.5} color={Colors.light.textMuted} strokeWidth={2} />
                      <Text style={styles.hoursText}>{BINRO_SUPPORT_HOURS}</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.contactButtonsRow}>
                  <Pressable
                    onPress={handleCall}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${BINRO_SUPPORT_PHONE_DISPLAY}`}
                    style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}>
                    <Phone size={15} color={Colors.light.surface} strokeWidth={2.2} />
                    <Text style={styles.callBtnText}>Call</Text>
                  </Pressable>

                  <Pressable
                    onPress={handleWhatsApp}
                    accessibilityRole="button"
                    accessibilityLabel={`WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY}`}
                    style={({ pressed }) => [styles.outlineActionBtn, pressed && styles.pressed]}>
                    <WhatsAppLogo size={16} />
                    <Text style={styles.outlineActionText}>WhatsApp</Text>
                  </Pressable>

                  <Pressable
                    onPress={handleEmail}
                    accessibilityRole="button"
                    accessibilityLabel={`Email ${BINRO_SUPPORT_EMAIL}`}
                    style={({ pressed }) => [styles.outlineActionBtn, pressed && styles.pressed]}>
                    <Mail size={15} color={Colors.light.text} strokeWidth={2} />
                    <Text style={styles.outlineActionText}>Email</Text>
                  </Pressable>
                </View>

                {contactError ? (
                  <Text style={styles.errorBanner}>{contactError}</Text>
                ) : null}

                <Pressable
                  onPress={() => router.push('/settings/support')}
                  accessibilityRole="button"
                  accessibilityLabel="Open Help & Support Center"
                  style={({ pressed }) => [styles.supportLinkRow, pressed && styles.pressed]}>
                  <Text style={styles.supportLinkText}>
                    Open Help Center, FAQs & Tickets
                    {openTicketsCount > 0 ? ` (${openTicketsCount} active)` : ''}
                  </Text>
                  <ChevronRight size={16} color={Colors.light.primary} strokeWidth={2.2} />
                </Pressable>
              </View>
            </View>

            <View style={styles.footer}>
              <View style={styles.footerBrandRow}>
                <Image source={BINRO_APP_ICON} contentFit="cover" style={styles.footerLogo} />
                <Text style={styles.footerBrand}>{BINRO_BRAND_NAME}</Text>
              </View>
              <Text style={styles.footerVersion}>Version {appVersion}</Text>
            </View>
          </View>
        </View>
      </ScrollView>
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
    paddingBottom: Spacing.five + 12,
  },
  heroBand: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: 22,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    backgroundColor: 'rgba(57, 116, 232, 0.14)',
  },
  heroInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 18,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    color: Colors.light.text,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: Colors.light.surface,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  identityMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  ownerName: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '700',
    color: Colors.light.text,
  },
  ownerEmail: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  roleBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: Colors.light.successMuted,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
  },
  roleBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.light.successText,
  },
  ownerIdText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    flexShrink: 0,
  },
  editPillText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  body: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: 18,
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 20,
  },
  supportSection: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
    paddingHorizontal: 2,
  },
  supportCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 14,
  },
  supportTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  supportAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  supportInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  supportTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  supportSubtitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  hoursText: {
    fontSize: 12,
    color: Colors.light.textMuted,
  },
  contactButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  callBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  callBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  outlineActionBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  outlineActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  errorBanner: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
    backgroundColor: Colors.light.expenseMuted,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  supportLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  supportLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 5,
  },
  footerBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerLogo: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  footerBrand: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  footerVersion: {
    fontSize: 12.5,
    color: Colors.light.textMuted,
  },
  pressed: {
    opacity: 0.72,
  },
});
