import { useRouter } from 'expo-router';
import { Clock, Headphones, Mail, Phone, Ticket } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  openSupportEmail,
  openSupportPhoneCall,
  openSupportWhatsApp,
} from '@/components/settings/support-contact-actions';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
} from '@/lib/support-constants';

export default function ContactUsScreen() {
  const router = useRouter();
  const [contactError, setContactError] = useState<string | null>(null);

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="contactUsBgGrad" fadeHeight={220} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <FinanceFormScreenHeader
            title="Contact Us"
            onBack={() => router.back()}
          />

          <View style={styles.heroCard}>
            <View style={styles.iconBadge}>
              <Headphones size={26} color={Colors.light.primary} strokeWidth={2} />
            </View>
            <Text style={styles.heroTitle}>{BINRO_SUPPORT_PHONE_DISPLAY}</Text>
            <Text style={styles.heroPhone}>{BINRO_SUPPORT_EMAIL}</Text>
            <View style={styles.hoursRow}>
              <Clock size={14} color={Colors.light.textMuted} strokeWidth={2} />
              <Text style={styles.hoursText}>{BINRO_SUPPORT_HOURS}</Text>
            </View>
            <Text style={styles.heroNote}>
              Reach out for help with properties, tenants, bookings, finance records, or account questions.
            </Text>
          </View>

          <View style={styles.actionsCard}>
            <Pressable
              onPress={() => {
                setContactError(null);
                void openSupportPhoneCall((msg) => setContactError(msg));
              }}
              accessibilityRole="button"
              accessibilityLabel={`Call ${BINRO_SUPPORT_PHONE_DISPLAY}`}
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Phone size={18} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.primaryBtnText}>Call {BINRO_SUPPORT_PHONE_DISPLAY}</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setContactError(null);
                void openSupportWhatsApp(
                  'Hi, I need assistance with BinRo PG.',
                  (msg) => setContactError(msg)
                );
              }}
              accessibilityRole="button"
              accessibilityLabel="Message on WhatsApp"
              style={({ pressed }) => [styles.outlineBtn, pressed && styles.pressed]}>
              <WhatsAppLogo size={19} />
              <Text style={styles.outlineBtnText}>Chat on WhatsApp</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setContactError(null);
                void openSupportEmail((msg) => setContactError(msg));
              }}
              accessibilityRole="button"
              accessibilityLabel={`Email ${BINRO_SUPPORT_EMAIL}`}
              style={({ pressed }) => [styles.outlineBtn, pressed && styles.pressed]}>
              <Mail size={18} color={Colors.light.text} strokeWidth={2} />
              <Text style={styles.outlineBtnText}>Email {BINRO_SUPPORT_EMAIL}</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/settings/support/create-ticket')}
              accessibilityRole="button"
              accessibilityLabel="Raise a Support Ticket"
              style={({ pressed }) => [styles.softBtn, pressed && styles.pressed]}>
              <Ticket size={18} color={Colors.light.primary} strokeWidth={2.1} />
              <Text style={styles.softBtnText}>Raise a Support Ticket</Text>
            </Pressable>

            {contactError ? <Text style={styles.errorText}>{contactError}</Text> : null}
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
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 16,
  },
  heroCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  heroPhone: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  hoursRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hoursText: {
    fontSize: 13,
    color: Colors.light.textMuted,
  },
  heroNote: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  actionsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 10,
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  outlineBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  outlineBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  softBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  softBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  errorText: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
    backgroundColor: Colors.light.expenseMuted,
    padding: 10,
    borderRadius: 10,
  },
  pressed: {
    opacity: 0.72,
  },
});
