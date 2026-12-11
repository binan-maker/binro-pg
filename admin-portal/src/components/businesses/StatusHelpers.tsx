import { StatusTag, type StatusTagProps } from '@/components/ui/surface';

type Tone = NonNullable<StatusTagProps['tone']>;

const BUSINESS_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  pending_owner: { label: 'Pending Owner', tone: 'warning' },
  active: { label: 'Active', tone: 'success' },
  suspended: { label: 'Suspended', tone: 'danger' },
  archived: { label: 'Archived', tone: 'neutral' },
};

const ONBOARDING_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  pending_verification: { label: 'Pending Verification', tone: 'warning' },
  onboarding_sent: { label: 'Onboarding Sent', tone: 'brand' },
  verified: { label: 'Verified (Unclaimed)', tone: 'brand' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const SUBSCRIPTION_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' },
  trial: { label: 'Trial', tone: 'brand' },
  pending: { label: 'Pending', tone: 'warning' },
  expired: { label: 'Expired', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  none: { label: 'No Subscription', tone: 'neutral' },
};

const ACCESS_POLICY_META: Record<string, { label: string; tone: Tone }> = {
  full_access: { label: 'Full Access', tone: 'success' },
  read_only_grace: { label: 'Read-Only Grace', tone: 'warning' },
  blocked: { label: 'Blocked', tone: 'danger' },
};

export const ONBOARDING_CHANNEL_LABELS: Record<string, string> = {
  whatsapp_link: 'WhatsApp Link',
  sms_link: 'SMS Link',
  email: 'Email',
  in_person: 'In Person',
  manual: 'Manual Outreach',
};

export function BusinessStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = BUSINESS_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function OnboardingStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = ONBOARDING_STATUS_META[status] ?? {
    label: status,
    tone: 'neutral',
  };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function SubscriptionStatusTag({
  status,
}: {
  status: string | null | undefined;
}) {
  if (!status) {
    return <span className="text-xs text-slate-500">None</span>;
  }
  const meta = SUBSCRIPTION_STATUS_META[status] ?? {
    label: status,
    tone: 'neutral',
  };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function AccessPolicyTag({ policy }: { policy: string | null | undefined }) {
  if (!policy) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = ACCESS_POLICY_META[policy] ?? { label: policy, tone: 'neutral' };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function formatOnboardingChannel(channel: string | null | undefined): string {
  if (!channel) {
    return '—';
  }
  return ONBOARDING_CHANNEL_LABELS[channel] ?? channel;
}

const PAYMENT_VERIFICATION_META: Record<string, { label: string; tone: Tone }> = {
  recorded: { label: 'Recorded (Unverified)', tone: 'neutral' },
  pending_verification: { label: 'Pending Verification', tone: 'warning' },
  verified: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  reversed: { label: 'Reversed', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'neutral' },
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  upi: 'UPI',
  bank_transfer: 'Bank Transfer',
  razorpay: 'Razorpay',
  stripe: 'Stripe',
  cash: 'Cash',
  other: 'Other',
};

export function PaymentVerificationStatusTag({
  status,
}: {
  status: string | null | undefined;
}) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = PAYMENT_VERIFICATION_META[status] ?? {
    label: status,
    tone: 'neutral',
  };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function formatPaymentMethod(method: string | null | undefined): string {
  if (!method) {
    return '—';
  }
  return PAYMENT_METHOD_LABELS[method] ?? method;
}

