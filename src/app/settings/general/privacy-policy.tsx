import {
  PolicyDocumentScreen,
  type PolicySection,
} from '@/components/settings/policy-document-screen';
import {
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_PHONE_DISPLAY,
} from '@/lib/support-constants';

const SECTIONS: readonly PolicySection[] = [
  {
    heading: '1. Information You Provide',
    bullets: [
      'Google account details used to authenticate your BinRo PG owner session (such as your email address and user ID).',
      'Optional profile details you choose to save, including full name, gender, profession, personal contact number, pincode, state, and profile photo.',
      'Business details, property setups, room configurations, tenant records, bookings, finance logs, and support ticket descriptions or screenshot attachments.',
    ],
  },
  {
    heading: '2. How Your Information Is Stored',
    body: 'BinRo PG uses owner-scoped isolation so each authenticated account accesses only its own records. Profile overrides, business profiles, preferences, support tickets, and workspace snapshots are stored locally on your device until cloud sync is enabled for those modules.',
  },
  {
    heading: '3. How We Use Information',
    bullets: [
      'To display your active PG workspace accurately across Home, Finance, Tenants, Property, and Profile screens.',
      'To calculate occupancy, pending dues, booking holds, and deposit balances from your real records.',
      'To help you track support tickets and attach proof screenshots locally.',
    ],
  },
  {
    heading: '4. Data Sharing',
    body: 'BinRo PG does not sell your personal information or tenant records to third-party advertisers. Information you choose to send via phone, WhatsApp, or email is handled under the respective communication channel you select.',
  },
  {
    heading: '5. Account & Data Removal',
    body: `You may request removal of your account and data at any time through Profile > Security & Activity > Account & Data Removal, by emailing ${BINRO_SUPPORT_EMAIL}, or by calling ${BINRO_SUPPORT_PHONE_DISPLAY}.`,
  },
];

export default function PrivacyPolicyScreen() {
  return (
    <PolicyDocumentScreen
      title="Privacy Policy"
      subtitle="BinRo PG"
      lastUpdated="December 2026"
      gradientId="privacyPolicyBgGrad"
      intro="This Privacy Policy explains how BinRo PG collects, stores, isolates, and protects information associated with your owner account."
      sections={SECTIONS}
    />
  );
}
