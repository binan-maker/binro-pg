import { PendingOwnersView } from '@/components/pending-owners/PendingOwnersView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { listPendingOwnerRegistrations } from '@/lib/admin/rpc';
import { pendingRegistrationFilterSchema } from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface PendingOwnersPageProps {
  searchParams: Promise<{
    search?: string;
    status?: string;
    page?: string;
    limit?: string;
  }>;
}

export default async function PendingOwnersPage({
  searchParams,
}: PendingOwnersPageProps) {
  const { admin } = await requirePlatformAdmin();
  const resolved = await searchParams;

  const rawLimit = Number.parseInt(resolved.limit ?? '25', 10);
  const limit = [25, 50, 100].includes(rawLimit) ? rawLimit : 25;
  const rawPage = Number.parseInt(resolved.page ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const offset = (page - 1) * limit;

  const parsedFilters = pendingRegistrationFilterSchema.safeParse({
    search: resolved.search,
    status: resolved.status || null,
    limit,
    offset,
  });

  const filters = parsedFilters.success
    ? parsedFilters.data
    : { search: null, status: null, limit: 25, offset: 0 };

  const registrations = await listPendingOwnerRegistrations(admin, filters);
  const totalCount = registrations[0]?.total_count ?? 0;

  return (
    <PendingOwnersView
      registrations={registrations}
      search={filters.search ?? ''}
      status={filters.status}
      page={page}
      limit={filters.limit}
      totalCount={totalCount}
    />
  );
}
