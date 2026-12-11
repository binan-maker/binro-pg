import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertCircle, ArrowLeft } from 'lucide-react';

import { SubscriptionDetailView } from '@/components/subscriptions/SubscriptionDetailView';
import { Surface } from '@/components/ui/surface';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import {
  getBusinessDetail,
  getSubscriptionDetailById,
  listPlatformAuditLogs,
  listSubscriptionPayments,
  listSubscriptionPlans,
} from '@/lib/admin/rpc';
import { uuidSchema } from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface SubscriptionDetailPageProps {
  params: Promise<{ subscriptionId: string }>;
  searchParams: Promise<{ businessId?: string }>;
}

export default async function SubscriptionDetailPage({
  params,
  searchParams,
}: SubscriptionDetailPageProps) {
  const { admin } = await requirePlatformAdmin();
  const { subscriptionId } = await params;
  const { businessId } = await searchParams;

  const parsedId = uuidSchema.safeParse(subscriptionId);
  if (!parsedId.success) {
    return (
      <Surface className="p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-[#DC2626]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900">
              Invalid Subscription Identifier
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              The requested subscription identifier is not a valid UUID.
            </p>
            <Link
              href="/subscriptions"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C63] hover:text-[#0C4A50]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Subscriptions
            </Link>
          </div>
        </div>
      </Surface>
    );
  }

  const subscription = await getSubscriptionDetailById(
    admin,
    parsedId.data,
    businessId,
  );
  if (!subscription) {
    notFound();
  }

  const [businessDetail, payments, businessAuditLogs, plans] = await Promise.all([
    getBusinessDetail(admin, subscription.business_id),
    listSubscriptionPayments(admin, {
      subscriptionId: subscription.id,
      limit: 200,
      offset: 0,
    }),
    listPlatformAuditLogs(admin, {
      businessId: subscription.business_id,
      limit: 200,
      offset: 0,
    }),
    listSubscriptionPlans(admin, true),
  ]);

  const paymentIds = new Set(payments.map((p) => p.id));
  const relevantLogs = businessAuditLogs.filter(
    (log) =>
      log.entity_id === subscription.id ||
      (log.entity_type === 'subscription_payment' && paymentIds.has(log.entity_id)),
  );
  const matchingPlan =
    plans.find((pl) => pl.id === subscription.plan_id) ?? null;

  return (
    <SubscriptionDetailView
      subscription={subscription}
      businessDetail={businessDetail}
      plan={matchingPlan}
      payments={payments}
      auditLogs={relevantLogs}
    />
  );
}
