import { BusinessesDirectoryView } from '@/components/businesses/BusinessesDirectoryView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { listBusinesses } from '@/lib/admin/rpc';
import {
  businessFilterSchema,
  normalizeOptionalQueryParam,
  type RawQueryParamValue,
} from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface BusinessesPageProps {
  searchParams: Promise<{
    search?: RawQueryParamValue;
    status?: RawQueryParamValue;
    page?: RawQueryParamValue;
    limit?: RawQueryParamValue;
  }>;
}

export default async function BusinessesPage({
  searchParams,
}: BusinessesPageProps) {
  const { admin } = await requirePlatformAdmin();
  const resolved = await searchParams;

  const rawLimitParam = normalizeOptionalQueryParam(resolved.limit);
  const rawLimit = Number.parseInt(rawLimitParam ?? '25', 10);
  const limit = [25, 50, 100].includes(rawLimit) ? rawLimit : 25;
  const rawPageParam = normalizeOptionalQueryParam(resolved.page);
  const rawPage = Number.parseInt(rawPageParam ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const offset = (page - 1) * limit;

  const parsedFilters = businessFilterSchema.safeParse({
    search: normalizeOptionalQueryParam(resolved.search),
    status: normalizeOptionalQueryParam(resolved.status),
    limit,
    offset,
  });

  const filters = parsedFilters.success
    ? parsedFilters.data
    : { search: null, status: null, limit: 25, offset: 0 };

  const businesses = await listBusinesses(admin, filters);
  const totalCount = businesses[0]?.total_count ?? 0;

  return (
    <BusinessesDirectoryView
      businesses={businesses}
      search={filters.search ?? ''}
      status={filters.status}
      page={page}
      limit={filters.limit}
      totalCount={totalCount}
    />
  );
}
