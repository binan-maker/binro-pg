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
    heading: '1. Acceptance of Terms',
    body: 'By signing into and using BinRo PG, you agree to these Terms & Conditions and confirm that you are authorized to manage the properties and resident records you enter into the app.',
  },
  {
    heading: '2. Account Responsibility',
    bullets: [
      'Keep your Google sign-in credentials secure and do not share access with unauthorized individuals.',
      'Ensure the resident, booking, rent, and deposit information you enter is accurate and lawfully collected.',
    ],
  },
  {
    heading: '3. Local Workspace Data',
    body: 'BinRo PG stores workspace records, profile overrides, preferences, and support tickets locally under your owner scope on this device. You are responsible for safeguarding your device against unauthorized physical access.',
  },
  {
    heading: '4. Acceptable Use',
    body: 'You agree not to misuse BinRo PG to store unlawful content, impersonate another operator, or attempt to bypass owner-level data isolation.',
  },
  {
    heading: '5. Updates & Support',
    body: `We may update these terms as BinRo PG evolves. For questions regarding these terms, email ${BINRO_SUPPORT_EMAIL} or call ${BINRO_SUPPORT_PHONE_DISPLAY}.`,
  },
];

export default function TermsAndConditionsScreen() {
  return (
    <PolicyDocumentScreen
      title="Terms & Conditions"
      subtitle="BinRo PG"
      lastUpdated="December 2026"
      gradientId="termsConditionsBgGrad"
      intro="Please review these terms carefully before managing your paying guest or hostel operations using BinRo PG."
      sections={SECTIONS}
    />
  );
}
