import { SubscriptionsDirectoryView } from '@/components/subscriptions/SubscriptionsDirectoryView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import {
  listBusinesses,
  listSubscriptionPlans,
  listSubscriptions,
} from '@/lib/admin/rpc';
import {
  normalizeOptionalQueryParam,
  type RawQueryParamValue,
  subscriptionFilterSchema,
  uuidSchema,
} from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface SubscriptionsPageProps {
  searchParams: Promise<{
    businessId?: RawQueryParamValue;
    status?: RawQueryParamValue;
    page?: RawQueryParamValue;
    limit?: RawQueryParamValue;
  }>;
}

export default async function SubscriptionsPage({
  searchParams,
}: SubscriptionsPageProps) {
  const { admin } = await requirePlatformAdmin();
  const resolved = await searchParams;

  const rawLimitParam = normalizeOptionalQueryParam(resolved.limit);
  const rawLimit = Number.parseInt(rawLimitParam ?? '25', 10);
  const limit = [25, 50, 100].includes(rawLimit) ? rawLimit : 25;
  const rawPageParam = normalizeOptionalQueryParam(resolved.page);
  const rawPage = Number.parseInt(rawPageParam ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const offset = (page - 1) * limit;

  const rawBusinessId = normalizeOptionalQueryParam(resolved.businessId);
  const validBusinessId =
    rawBusinessId !== undefined ? uuidSchema.safeParse(rawBusinessId) : null;
  const invalidBusinessId = Boolean(
    rawBusinessId !== undefined && validBusinessId && !validBusinessId.success,
  );

  const parsedFilters = subscriptionFilterSchema.safeParse({
    businessId:
      validBusinessId && validBusinessId.success
        ? validBusinessId.data
        : undefined,
    status: normalizeOptionalQueryParam(resolved.status),
    limit,
    offset,
  });

  const filters = parsedFilters.success
    ? parsedFilters.data
    : { businessId: null, status: null, limit: 25, offset: 0 };

  const [subscriptions, businesses, plans] = await Promise.all([
    listSubscriptions(admin, filters),
    listBusinesses(admin, { limit: 200, offset: 0 }),
    listSubscriptionPlans(admin, false),
  ]);

  const totalCount = subscriptions[0]?.total_count ?? 0;

  return (
    <SubscriptionsDirectoryView
      subscriptions={subscriptions}
      businesses={businesses}
      plans={plans}
      businessId={filters.businessId ?? ''}
      invalidBusinessId={invalidBusinessId}
      status={filters.status}
      page={page}
      limit={filters.limit}
      totalCount={totalCount}
    />
  );
}
