import {
  mapBedRow,
  mapBuildingRow,
  mapFloorRow,
  mapRoomRow,
} from '@/features/structure/repository';
import type { ActiveStayOccupancyRecord } from '@/features/structure/types';

import type {
  HomeDbClientLike,
  HomeQueryListResponse,
  HomeRawPropertyDataset,
} from './types';

const PAGE_SIZE = 500;
const MAX_RECORDS_PER_ENTITY = 10000;

async function fetchAllPaginatedRows<T extends { property_id: string }>(
  propertyId: string,
  fetchPage: (opts: {
    limit: number;
    offset: number;
  }) => Promise<HomeQueryListResponse<T>>
): Promise<{ rows: T[]; isTruncated: boolean }> {
  const collected: T[] = [];
  let offset = 0;
  let isTruncated = false;

  while (collected.length < MAX_RECORDS_PER_ENTITY) {
    const res = await fetchPage({ limit: PAGE_SIZE, offset });
    if (res.error) {
      throw res.error;
    }
    const pageRows = (res.data ?? []).filter(
      (row) => row.property_id === propertyId
    );
    collected.push(...pageRows);

    if ((res.data ?? []).length < PAGE_SIZE) {
      break;
    }
    offset += PAGE_SIZE;

    if (collected.length >= MAX_RECORDS_PER_ENTITY) {
      isTruncated = true;
      break;
    }
  }

  return {
    rows: collected.slice(0, MAX_RECORDS_PER_ENTITY),
    isTruncated,
  };
}

export async function fetchHomePropertyDataset(
  client: HomeDbClientLike,
  propertyId: string
): Promise<HomeRawPropertyDataset> {
  const [
    buildingsRes,
    floorsRes,
    roomsRes,
    bedsRes,
    staysRes,
    tenantsRes,
    agreementsRes,
    periodsPage,
    paymentsPage,
    allocationsPage,
    depositsPage,
    depositTxnsPage,
  ] = await Promise.all([
    client.listBuildings(propertyId),
    client.listFloors(propertyId),
    client.listRooms(propertyId),
    client.listBeds(propertyId),
    client.listActiveStays(propertyId),
    client.listTenants(propertyId),
    client.listAgreements(propertyId),
    fetchAllPaginatedRows(propertyId, (opts) =>
      client.listBillingPeriods(propertyId, opts)
    ),
    fetchAllPaginatedRows(propertyId, (opts) =>
      client.listPayments(propertyId, opts)
    ),
    fetchAllPaginatedRows(propertyId, (opts) =>
      client.listPaymentAllocations(propertyId, opts)
    ),
    fetchAllPaginatedRows(propertyId, (opts) =>
      client.listSecurityDeposits(propertyId, opts)
    ),
    fetchAllPaginatedRows(propertyId, (opts) =>
      client.listDepositTransactions(propertyId, opts)
    ),
  ]);

  if (buildingsRes.error) throw buildingsRes.error;
  if (floorsRes.error) throw floorsRes.error;
  if (roomsRes.error) throw roomsRes.error;
  if (bedsRes.error) throw bedsRes.error;
  if (staysRes.error) throw staysRes.error;
  if (tenantsRes.error) throw tenantsRes.error;
  if (agreementsRes.error) throw agreementsRes.error;

  const buildings = (buildingsRes.data ?? [])
    .filter((b) => b.property_id === propertyId)
    .map(mapBuildingRow);
  const floors = (floorsRes.data ?? [])
    .filter((f) => f.property_id === propertyId)
    .map(mapFloorRow);
  const rooms = (roomsRes.data ?? [])
    .filter((r) => r.property_id === propertyId)
    .map(mapRoomRow);
  const beds = (bedsRes.data ?? [])
    .filter((b) => b.property_id === propertyId)
    .map(mapBedRow);

  const tenants = (tenantsRes.data ?? []).filter(
    (t) => t.property_id === propertyId
  );
  const tenantById = new Map(tenants.map((t) => [t.id, t]));

  const rawActiveStays = (staysRes.data ?? []).filter(
    (s) => s.property_id === propertyId && s.status === 'active'
  );

  const activeStays: ActiveStayOccupancyRecord[] = rawActiveStays.map((s) => {
    const tenant = tenantById.get(s.tenant_id);
    const tenantStatus: 'active' | 'archived' =
      tenant?.status === 'archived' ? 'archived' : 'active';
    return {
      stayId: s.id,
      propertyId: s.property_id,
      tenantId: s.tenant_id,
      bedId: s.bed_id,
      checkInDate: s.check_in_date,
      status: 'active',
      tenantName: tenant?.full_name ?? 'Assigned Tenant',
      tenantPhoneE164: tenant?.phone_e164 ?? null,
      tenantStatus,
    };
  });

  const agreements = (agreementsRes.data ?? []).filter(
    (a) => a.property_id === propertyId
  );

  return {
    propertyId,
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    rawActiveStays,
    tenants,
    agreements,
    billingPeriods: periodsPage.rows,
    payments: paymentsPage.rows,
    paymentAllocations: allocationsPage.rows,
    deposits: depositsPage.rows,
    depositTransactions: depositTxnsPage.rows,
    isTruncated:
      periodsPage.isTruncated ||
      paymentsPage.isTruncated ||
      allocationsPage.isTruncated ||
      depositsPage.isTruncated ||
      depositTxnsPage.isTruncated,
  };
}
