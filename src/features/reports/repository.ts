import {
  mapBedRow,
  mapBuildingRow,
  mapFloorRow,
  mapRoomRow,
} from '@/features/structure/repository';
import type { ActiveStayOccupancyRecord } from '@/features/structure/types';

import type {
  ReportQueryListResponse,
  ReportsDbClientLike,
  ReportsRawPropertyDataset,
} from './types';

export const REPORTS_PAGE_SIZE = 500;
export const REPORTS_MAX_RECORDS_PER_ENTITY = 10000;

async function fetchAllPaginatedPropertyRows<T extends { property_id: string }>(
  propertyId: string,
  fetchPage: (opts: {
    limit: number;
    offset: number;
  }) => Promise<ReportQueryListResponse<T>>
): Promise<{ rows: T[]; isTruncated: boolean }> {
  const collected: T[] = [];
  let offset = 0;
  let isTruncated = false;

  while (collected.length < REPORTS_MAX_RECORDS_PER_ENTITY) {
    const res = await fetchPage({ limit: REPORTS_PAGE_SIZE, offset });
    if (res.error) {
      throw res.error;
    }

    const rawRows = res.data ?? [];
    const scopedRows = rawRows.filter((row) => row.property_id === propertyId);
    collected.push(...scopedRows);

    if (rawRows.length < REPORTS_PAGE_SIZE) {
      break;
    }

    offset += REPORTS_PAGE_SIZE;

    if (collected.length >= REPORTS_MAX_RECORDS_PER_ENTITY) {
      isTruncated = true;
      break;
    }
  }

  return {
    rows: collected.slice(0, REPORTS_MAX_RECORDS_PER_ENTITY),
    isTruncated,
  };
}

export async function fetchReportsPropertyDataset(
  client: ReportsDbClientLike,
  propertyId: string
): Promise<ReportsRawPropertyDataset> {
  const [
    buildingsRes,
    floorsRes,
    roomsRes,
    bedsRes,
    paymentMethodsRes,
    staysPage,
    tenantsPage,
    agreementsPage,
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
    client.listPaymentMethods(),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listStays(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listTenants(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listAgreements(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listBillingPeriods(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listPayments(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listPaymentAllocations(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listSecurityDeposits(propertyId, opts)
    ),
    fetchAllPaginatedPropertyRows(propertyId, (opts) =>
      client.listDepositTransactions(propertyId, opts)
    ),
  ]);

  if (buildingsRes.error) throw buildingsRes.error;
  if (floorsRes.error) throw floorsRes.error;
  if (roomsRes.error) throw roomsRes.error;
  if (bedsRes.error) throw bedsRes.error;
  if (paymentMethodsRes.error) throw paymentMethodsRes.error;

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

  const tenantById = new Map(tenantsPage.rows.map((t) => [t.id, t]));

  const activeStays: ActiveStayOccupancyRecord[] = staysPage.rows
    .filter((s) => s.status === 'active')
    .map((s) => {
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

  const truncatedEntities: string[] = [];
  if (staysPage.isTruncated) truncatedEntities.push('Stays');
  if (tenantsPage.isTruncated) truncatedEntities.push('Tenants');
  if (agreementsPage.isTruncated) truncatedEntities.push('Rent Agreements');
  if (periodsPage.isTruncated) truncatedEntities.push('Billing Periods');
  if (paymentsPage.isTruncated) truncatedEntities.push('Payments');
  if (allocationsPage.isTruncated) truncatedEntities.push('Payment Allocations');
  if (depositsPage.isTruncated) truncatedEntities.push('Security Deposits');
  if (depositTxnsPage.isTruncated) truncatedEntities.push('Deposit Transactions');

  return {
    propertyId,
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    stays: staysPage.rows,
    tenants: tenantsPage.rows,
    agreements: agreementsPage.rows,
    billingPeriods: periodsPage.rows,
    paymentMethods: paymentMethodsRes.data ?? [],
    payments: paymentsPage.rows,
    paymentAllocations: allocationsPage.rows,
    deposits: depositsPage.rows,
    depositTransactions: depositTxnsPage.rows,
    isTruncated: truncatedEntities.length > 0,
    truncatedEntities,
  };
}
