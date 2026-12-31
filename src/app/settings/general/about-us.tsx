import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import {
  PolicyDocumentScreen,
  type PolicySection,
} from '@/components/settings/policy-document-screen';
import { Colors } from '@/constants/theme';
import {
  BINRO_BRAND_NAME,
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
} from '@/lib/support-constants';
import BINRO_APP_ICON from '../../../../assets/images/icon.png';

const SECTIONS: readonly PolicySection[] = [
  {
    heading: 'Our Mission',
    body: 'BinRo PG is built to help paying guest owners, hostel operators, and property managers run daily operations with clarity, speed, and reliable financial tracking — all from one mobile workspace.',
  },
  {
    heading: 'What You Can Manage',
    bullets: [
      'Multiple properties, floors, rooms, and bed-level sharing capacity.',
      'Active tenants, room transfers, bookings with bed reservations, and moved-out history.',
      'Rent collections, pending dues, expenses, and post-checkout security deposit refunds.',
      'Owner-isolated profiles, business details, preferences, and support tickets.',
    ],
  },
  {
    heading: 'Built for Reliability',
    body: 'Every workspace in BinRo PG is scoped to the authenticated owner account to keep records cleanly separated on shared devices. Core operations work smoothly without cluttered screens or guesswork.',
  },
  {
    heading: 'Support & Availability',
    body: `Questions or feedback? Call or WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY} (${BINRO_SUPPORT_HOURS}), email ${BINRO_SUPPORT_EMAIL}, or raise a ticket inside Help & Support.`,
  },
];

export default function AboutUsScreen() {
  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <PolicyDocumentScreen
      title="About Us"
      subtitle={BINRO_BRAND_NAME}
      gradientId="aboutUsBgGrad"
      intro="Simple, dependable property and resident management built for PG and hostel operators across India."
      sections={SECTIONS}
      footer={
        <View style={styles.brandCard}>
          <Image source={BINRO_APP_ICON} contentFit="cover" style={styles.logo} />
          <View style={styles.brandTextWrap}>
            <Text style={styles.brandTitle}>{BINRO_BRAND_NAME}</Text>
            <Text style={styles.brandVersion}>Version {version}</Text>
          </View>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  brandCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 12,
  },
  brandTextWrap: {
    gap: 2,
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  brandVersion: {
    fontSize: 13,
    color: Colors.light.textMuted,
  },
});
