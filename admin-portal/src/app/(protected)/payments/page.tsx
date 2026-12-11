import { PaymentsDirectoryView } from '@/components/payments/PaymentsDirectoryView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import {
  listBusinesses,
  listSubscriptionPayments,
  listSubscriptions,
} from '@/lib/admin/rpc';
import {
  subscriptionPaymentFilterSchema,
  uuidSchema,
} from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface PaymentsPageProps {
  searchParams: Promise<{
    verificationStatus?: string;
    businessId?: string;
    subscriptionId?: string;
    page?: string;
    limit?: string;
  }>;
}

export default async function PaymentsPage({ searchParams }: PaymentsPageProps) {
  const { admin } = await requirePlatformAdmin();
  const resolved = await searchParams;

  const rawLimit = Number.parseInt(resolved.limit ?? '25', 10);
  const limit = [25, 50, 100].includes(rawLimit) ? rawLimit : 25;
  const rawPage = Number.parseInt(resolved.page ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const offset = (page - 1) * limit;

  const rawBusinessId = resolved.businessId?.trim() ?? '';
  const validBusinessId =
    rawBusinessId.length > 0 ? uuidSchema.safeParse(rawBusinessId) : null;
  const invalidBusinessId = Boolean(
    rawBusinessId.length > 0 && validBusinessId && !validBusinessId.success,
  );

  const rawSubscriptionId = resolved.subscriptionId?.trim() ?? '';
  const validSubscriptionId =
    rawSubscriptionId.length > 0
      ? uuidSchema.safeParse(rawSubscriptionId)
      : null;
  const invalidSubscriptionId = Boolean(
    rawSubscriptionId.length > 0 &&
      validSubscriptionId &&
      !validSubscriptionId.success,
  );

  const parsedFilters = subscriptionPaymentFilterSchema.safeParse({
    verificationStatus: resolved.verificationStatus || null,
    businessId:
      validBusinessId && validBusinessId.success ? validBusinessId.data : null,
    subscriptionId:
      validSubscriptionId && validSubscriptionId.success
        ? validSubscriptionId.data
        : null,
    limit,
    offset,
  });

  const filters = parsedFilters.success
    ? parsedFilters.data
    : {
        verificationStatus: null,
        businessId: null,
        subscriptionId: null,
        limit: 25,
        offset: 0,
      };

  const [payments, businesses, subscriptions] = await Promise.all([
    listSubscriptionPayments(admin, filters),
    listBusinesses(admin, { limit: 200, offset: 0 }),
    listSubscriptions(admin, { limit: 200, offset: 0 }),
  ]);

  const totalCount = payments[0]?.total_count ?? 0;

  return (
    <PaymentsDirectoryView
      payments={payments}
      businesses={businesses}
      subscriptions={subscriptions}
      verificationStatus={filters.verificationStatus}
      businessId={filters.businessId ?? ''}
      subscriptionId={filters.subscriptionId ?? ''}
      invalidBusinessId={invalidBusinessId}
      invalidSubscriptionId={invalidSubscriptionId}
      page={page}
      limit={filters.limit}
      totalCount={totalCount}
    />
  );
}
