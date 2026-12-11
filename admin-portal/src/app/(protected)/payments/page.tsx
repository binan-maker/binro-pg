import { PaymentsDirectoryView } from '@/components/payments/PaymentsDirectoryView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import {
  listBusinesses,
  listSubscriptionPayments,
  listSubscriptions,
} from '@/lib/admin/rpc';
import {
  normalizeOptionalQueryParam,
  type RawQueryParamValue,
  subscriptionPaymentFilterSchema,
  uuidSchema,
} from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface PaymentsPageProps {
  searchParams: Promise<{
    verificationStatus?: RawQueryParamValue;
    businessId?: RawQueryParamValue;
    subscriptionId?: RawQueryParamValue;
    page?: RawQueryParamValue;
    limit?: RawQueryParamValue;
  }>;
}

export default async function PaymentsPage({ searchParams }: PaymentsPageProps) {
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

  const rawSubscriptionId = normalizeOptionalQueryParam(resolved.subscriptionId);
  const validSubscriptionId =
    rawSubscriptionId !== undefined
      ? uuidSchema.safeParse(rawSubscriptionId)
      : null;
  const invalidSubscriptionId = Boolean(
    rawSubscriptionId !== undefined &&
      validSubscriptionId &&
      !validSubscriptionId.success,
  );

  const parsedFilters = subscriptionPaymentFilterSchema.safeParse({
    verificationStatus: normalizeOptionalQueryParam(resolved.verificationStatus),
    businessId:
      validBusinessId && validBusinessId.success
        ? validBusinessId.data
        : undefined,
    subscriptionId:
      validSubscriptionId && validSubscriptionId.success
        ? validSubscriptionId.data
        : undefined,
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
