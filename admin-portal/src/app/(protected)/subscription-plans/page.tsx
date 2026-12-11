import { SubscriptionPlansView } from '@/components/subscriptions/SubscriptionPlansView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { listSubscriptionPlans } from '@/lib/admin/rpc';

export const dynamic = 'force-dynamic';

export default async function SubscriptionPlansPage() {
  const { admin } = await requirePlatformAdmin();
  const plans = await listSubscriptionPlans(admin, true);

  return <SubscriptionPlansView plans={plans} />;
}
