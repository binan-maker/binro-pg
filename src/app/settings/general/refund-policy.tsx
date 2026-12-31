import {
  PolicyDocumentScreen,
  type PolicySection,
} from '@/components/settings/policy-document-screen';
import {
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
  BINRO_SUPPORT_TEAM_NAME,
} from '@/lib/support-constants';

const SECTIONS: readonly PolicySection[] = [
  {
    heading: '1. App Usage & Billing',
    body: 'BinRo PG currently tracks your PG properties, tenants, bookings, finance logs, and deposit records without charging in-app subscription fees during this local workspace release.',
  },
  {
    heading: '2. Tenant Security Deposits & Rent Refunds',
    body: 'Refunds recorded inside BinRo PG (such as security deposit refunds or dues adjustments after checkout) are bookkeeping records managed directly between you as the PG owner and your residents. BinRo PG does not hold or transfer tenant funds.',
  },
  {
    heading: '3. Future Paid Services',
    body: 'If paid plans or add-on services are introduced in future releases, applicable cancellation windows, refund eligibility, and processing timelines will be clearly shown before any payment is made.',
  },
  {
    heading: '4. Assistance With Billing or Refunds',
    body: `For any questions regarding refunds or cancellations, contact ${BINRO_SUPPORT_TEAM_NAME} at ${BINRO_SUPPORT_PHONE_DISPLAY} (${BINRO_SUPPORT_HOURS}) or raise a support ticket in Help & Support.`,
  },
];

export default function RefundPolicyScreen() {
  return (
    <PolicyDocumentScreen
      title="Refund Policy"
      subtitle="Cancellation & refund guidelines"
      lastUpdated="December 2026"
      gradientId="refundPolicyBgGrad"
      intro="This policy outlines how cancellations and refunds apply to BinRo PG usage and tenant deposit records."
      sections={SECTIONS}
    />
  );
}
