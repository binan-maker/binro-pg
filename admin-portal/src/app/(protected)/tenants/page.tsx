import { TenantsDirectoryView } from '@/components/tenants/TenantsDirectoryView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import {
  AdminRpcDomainError,
  getBusinessDetail,
  listBusinesses,
  listPropertyInventoryBeds,
  listTenants,
} from '@/lib/admin/rpc';
import {
  parseTenantDirectorySearchParams,
  type RawQueryParamValue,
} from '@/lib/validation/admin-queries';
import type { PropertyInventoryBedItem } from '@/types/admin';

export const dynamic = 'force-dynamic';

interface TenantsPageProps {
  searchParams: Promise<{
    businessId?: RawQueryParamValue;
    propertyId?: RawQueryParamValue;
    status?: RawQueryParamValue;
    occupancy?: RawQueryParamValue;
    search?: RawQueryParamValue;
    page?: RawQueryParamValue;
    limit?: RawQueryParamValue;
    includeInactive?: RawQueryParamValue;
  }>;
}

export default async function TenantsPage({ searchParams }: TenantsPageProps) {
  const { admin } = await requirePlatformAdmin();
  const resolved = await searchParams;

  const {
    filters,
    includeInactiveBeds,
    invalidBusinessId,
    invalidPropertyId,
  } = parseTenantDirectorySearchParams(resolved);

  const inventoryPromise: Promise<{
    beds: PropertyInventoryBedItem[];
    error: string | null;
  }> = filters.propertyId
    ? listPropertyInventoryBeds(admin, {
        propertyId: filters.propertyId,
        includeInactive: includeInactiveBeds,
      })
        .then((beds) => ({ beds, error: null }))
        .catch((err: unknown) => ({
          beds: [],
          error:
            err instanceof AdminRpcDomainError
              ? err.message
              : 'Unable to load bed inventory for the selected property.',
        }))
    : Promise.resolve({ beds: [], error: null });

  const businessDetailPromise = filters.businessId
    ? getBusinessDetail(admin, filters.businessId).catch(() => null)
    : Promise.resolve(null);

  const [tenants, businesses, businessDetail, inventoryResult] =
    await Promise.all([
      listTenants(admin, filters),
      listBusinesses(admin, { limit: 200, offset: 0 }),
      businessDetailPromise,
      inventoryPromise,
    ]);

  const totalCount = tenants[0]?.total_count ?? 0;

  return (
    <TenantsDirectoryView
      tenants={tenants}
      businesses={businesses}
      businessProperties={businessDetail?.properties ?? []}
      businessId={filters.businessId ?? ''}
      propertyId={filters.propertyId ?? ''}
      invalidBusinessId={invalidBusinessId}
      invalidPropertyId={invalidPropertyId}
      status={filters.status}
      occupancy={filters.occupancy}
      search={filters.search ?? ''}
      page={filters.page}
      limit={filters.limit}
      totalCount={totalCount}
      inventoryBeds={inventoryResult.beds}
      inventoryError={inventoryResult.error}
      includeInactiveBeds={includeInactiveBeds}
    />
  );
}
