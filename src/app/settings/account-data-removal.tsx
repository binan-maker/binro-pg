import { useRouter } from 'expo-router';
import { Phone, Ticket } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  PolicyDocumentScreen,
  type PolicySection,
} from '@/components/settings/policy-document-screen';
import {
  openSupportPhoneCall,
  openSupportWhatsApp,
} from '@/components/settings/support-contact-actions';
import { Colors } from '@/constants/theme';
import {
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
} from '@/lib/support-constants';

const SECTIONS: readonly PolicySection[] = [
  {
    heading: 'Overview',
    body: 'At BinRo PG, you remain in control of your account and property records. You may request permanent removal of your account profile and workspace data at any time.',
  },
  {
    heading: 'What Data Can Be Removed',
    bullets: [
      'Your BinRo PG sign-in profile and personal profile overrides (name, photo, contact details, state, and pincode).',
      'Property business profiles, room configurations, tenant records, bookings, and finance entries stored in your account.',
      'App preferences and support ticket history associated with your owner ID.',
    ],
  },
  {
    heading: 'How to Request Account & Data Removal',
    bullets: [
      'Create a support ticket under the "Account & Data Removal" category from the button below.',
      `Or contact us directly via Phone/WhatsApp at ${BINRO_SUPPORT_PHONE_DISPLAY} (${BINRO_SUPPORT_HOURS}) or email ${BINRO_SUPPORT_EMAIL}.`,
      'Please include your registered Google email address so we can verify account ownership before processing deletion.',
    ],
  },
  {
    heading: 'Device-Local Data Notice',
    body: 'Property records, profile overrides, preferences, and support tickets saved locally on your device remain isolated per owner ID. Signing out stops access to your workspace on the device until you sign in again. Uninstalling the app also removes device-local data.',
  },
  {
    heading: 'Retention & Verification',
    body: 'Once a deletion request is verified, account deletion is permanent and cannot be undone. Certain minimal records may be retained briefly only where required by law or to prevent fraud.',
  },
];

export default function AccountDataRemovalScreen() {
  const router = useRouter();
  const [contactError, setContactError] = useState<string | null>(null);

  return (
    <PolicyDocumentScreen
      title="Account & Data Removal"
      subtitle="Data deletion policy & request"
      lastUpdated="December 2026"
      gradientId="accountRemovalBgGrad"
      intro="This page explains how BinRo PG handles account deletion and data removal requests for PG owners and operators."
      sections={SECTIONS}
      footer={
        <View style={styles.actionCard}>
          <Text style={styles.actionTitle}>Request Data Removal</Text>
          <Text style={styles.actionSubtitle}>
            Reach us at {BINRO_SUPPORT_PHONE_DISPLAY}, email {BINRO_SUPPORT_EMAIL}, or open a removal ticket.
          </Text>

          <Pressable
            onPress={() =>
              router.push({
                pathname: '/settings/support/create-ticket',
                params: { category: 'data_privacy' },
              })
            }
            accessibilityRole="button"
            accessibilityLabel="Create Account Removal Ticket"
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
            <Ticket size={17} color={Colors.light.surface} strokeWidth={2.2} />
            <Text style={styles.primaryBtnText}>Create Support Ticket</Text>
          </Pressable>

          <View style={styles.rowBtns}>
            <Pressable
              onPress={() => {
                setContactError(null);
                void openSupportPhoneCall((msg) => setContactError(msg));
              }}
              accessibilityRole="button"
              accessibilityLabel={`Call ${BINRO_SUPPORT_PHONE_DISPLAY}`}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Phone size={15} color={Colors.light.primary} strokeWidth={2.1} />
              <Text style={styles.secondaryBtnText}>Call</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setContactError(null);
                void openSupportWhatsApp(
                  'Hi, I would like to request account and data removal for my BinRo PG account.',
                  (msg) => setContactError(msg)
                );
              }}
              accessibilityRole="button"
              accessibilityLabel={`WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY}`}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <WhatsAppLogo size={16} />
              <Text style={styles.secondaryBtnText}>WhatsApp</Text>
            </Pressable>
          </View>

          {contactError ? <Text style={styles.errorText}>{contactError}</Text> : null}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  actionCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 12,
  },
  actionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  actionSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  rowBtns: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  errorText: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
  },
  pressed: {
    opacity: 0.72,
  },
});
