import {
  addPaiseSafe,
  computePaymentAllocationSummary,
  summarizeStayFinancials,
} from '@/features/financial';
import { compareIsoDates } from '@/features/rent/dates';
import type { PaymentStatus } from '@/lib/supabase/types';

import {
  extractAllowlistedAuditContext,
  getEntityTypesForAuditCategory,
  isValidAuditCategory,
  sanitizeFinancialAuditLogRows,
  validateAuditCursor,
} from './audit-history';
import type {
  FinancialAuditCursor,
  FinancialAuditEventCategory,
  FinancialAuditLogSummaryDbRow,
  NormalizedPaymentAllocationItem,
  PaymentAllocationDbRow,
  PaymentAllocationDetail,
  PaymentAuditLogsSectionState,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentDetailBundle,
  PaymentLineageNode,
  PaymentMethodDbRow,
  PaymentMethodRecord,
  PaymentQuerySingleResponse,
  PaymentStayContextDbRow,
  PaymentSummaryCardItem,
  PaymentTenantSummaryDbRow,
  PersistedPayment,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
  PropertyPaymentSummaryTotals,
  SanitizedAuditHistoryItem,
} from './types';
import {
  isValidUuid,
  normalizeAllocationListForComparison,
} from './validation';

const SUMMARY_PAGE_SIZE = 250;
const SUMMARY_MAX_PAGES = 40;
export const MAX_LINEAGE_HOPS = 25;

export function mapPaymentMethodRecord(
  row: PaymentMethodDbRow
): PaymentMethodRecord {
  return {
    code: row.code,
    label: row.label,
    requiresReference: row.requires_reference,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export function mapPaymentRecord(row: PaymentDbRow): PersistedPayment {
  return {
    id: row.id,
    propertyId: row.property_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    paymentDate: row.payment_date,
    amountPaise: row.amount_paise,
    paymentMethodCode: row.payment_method_code,
    reference: row.reference,
    notes: row.notes,
    status: row.status,
    supersedesPaymentId: row.supersedes_payment_id,
    reversedAt: row.reversed_at,
    reversedBy: row.reversed_by,
    reversalReason: row.reversal_reason,
    idempotencyKey: row.idempotency_key,
    idempotencyRequestHash: row.idempotency_request_hash,
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPaymentAllocationRecord(
  row: PaymentAllocationDbRow
): PersistedPaymentAllocation {
  return {
    id: row.id,
    paymentId: row.payment_id,
    billingPeriodId: row.billing_period_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    propertyId: row.property_id,
    amountPaise: row.amount_paise,
    status: row.status,
    allocationSource: row.allocation_source,
    reconciledFromAllocationId: row.reconciled_from_allocation_id,
    reversedAt: row.reversed_at,
    reversedBy: row.reversed_by,
    reversalReason: row.reversal_reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPaymentBillingPeriodRecord(
  row: PaymentBillingPeriodDbRow
): PersistedPaymentBillingPeriod {
  return {
    id: row.id,
    propertyId: row.property_id,
    agreementId: row.agreement_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    billingCycle: row.billing_cycle,
    periodStart: row.period_start,
    periodEndExclusive: row.period_end_exclusive,
    dueDate: row.due_date,
    occupiedDays: row.occupied_days,
    denominatorDays: row.denominator_days,
    calculatedAmountPaise: row.calculated_amount_paise,
    status: row.status,
    createdAt: row.created_at,
  };
}

function sortAuditRowsDescending(
  rows: readonly FinancialAuditLogSummaryDbRow[]
): FinancialAuditLogSummaryDbRow[] {
  const byId = new Map<string, FinancialAuditLogSummaryDbRow>();
  for (const row of rows) {
    byId.set(row.id, row);
  }
  return [...byId.values()].sort((a, b) => {
    const aMs = Date.parse(a.created_at);
    const bMs = Date.parse(b.created_at);
    if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) {
      return bMs - aMs;
    }
    const timeDiff = b.created_at.localeCompare(a.created_at);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

export function sortPaymentsDescending(
  payments: readonly PersistedPayment[]
): PersistedPayment[] {
  return [...payments].sort((a, b) => {
    const dateDiff = compareIsoDates(b.paymentDate, a.paymentDate);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    const createdDiff = b.createdAt.localeCompare(a.createdAt);
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

function throwFirstError(
  responses: readonly { error: unknown | null }[]
): void {
  for (const res of responses) {
    if (res.error) {
      throw res.error;
    }
  }
}

async function safeLookupPayment(
  promise: Promise<PaymentQuerySingleResponse<PaymentDbRow>>
): Promise<{ data: PaymentDbRow | null; failed: boolean }> {
  try {
    const res = await promise;
    if (res.error) {
      return { data: null, failed: true };
    }
    return { data: res.data, failed: false };
  } catch {
    return { data: null, failed: true };
  }
}

function formatMethodFallbackLabel(code: string): string {
  const words = code
    .trim()
    .split('_')
    .filter((w) => w.length > 0)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.length > 0 ? words.join(' ') : 'Payment Method';
}

function buildAllocationDetails(
  allocations: readonly PersistedPaymentAllocation[],
  periodsById: ReadonlyMap<string, PersistedPaymentBillingPeriod>
): PaymentAllocationDetail[] {
  const sorted = [...allocations].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'active' ? -1 : 1;
    }
    const timeDiff = a.createdAt.localeCompare(b.createdAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.id.localeCompare(b.id);
  });

  return sorted.map((alloc) => {
    const period = periodsById.get(alloc.billingPeriodId);
    return {
      ...alloc,
      periodStart: period?.periodStart ?? null,
      periodEndExclusive: period?.periodEndExclusive ?? null,
      dueDate: period?.dueDate ?? null,
      periodCalculatedAmountPaise: period?.calculatedAmountPaise ?? null,
      periodStatus: period?.status ?? null,
    };
  });
}

function buildPaymentSummaryCardItems(params: {
  payments: readonly PersistedPayment[];
  allocations: readonly PersistedPaymentAllocation[];
  periodsById: ReadonlyMap<string, PersistedPaymentBillingPeriod>;
  methodsByCode: ReadonlyMap<string, PaymentMethodRecord>;
  staysById: ReadonlyMap<string, PaymentStayContextDbRow>;
  tenantsById: ReadonlyMap<string, PaymentTenantSummaryDbRow>;
  supersedingIdByOriginalId: ReadonlyMap<string, string>;
}): PaymentSummaryCardItem[] {
  const allocsByPayment = new Map<string, PersistedPaymentAllocation[]>();
  for (const alloc of params.allocations) {
    const list = allocsByPayment.get(alloc.paymentId) ?? [];
    list.push(alloc);
    allocsByPayment.set(alloc.paymentId, list);
  }

  return sortPaymentsDescending(params.payments).map((payment) => {
    const paymentAllocs = allocsByPayment.get(payment.id) ?? [];
    const method = params.methodsByCode.get(payment.paymentMethodCode);
    const stay = params.staysById.get(payment.stayId);
    const tenant = params.tenantsById.get(payment.tenantId);

    return {
      payment,
      methodLabel:
        method?.label ?? formatMethodFallbackLabel(payment.paymentMethodCode),
      methodIsActive: method?.isActive ?? false,
      tenantName: tenant?.full_name ?? 'Resident',
      tenantStatus: tenant?.status ?? 'active',
      stayStatus: stay?.status ?? null,
      stayCheckInDate: stay?.check_in_date ?? null,
      stayCheckOutDate: stay?.check_out_date ?? null,
      allocations: buildAllocationDetails(paymentAllocs, params.periodsById),
      allocationSummary: computePaymentAllocationSummary(payment, paymentAllocs),
      supersedingPaymentId:
        params.supersedingIdByOriginalId.get(payment.id) ?? null,
    };
  });
}

export interface LoadedPaymentMethods {
  allMethods: PaymentMethodRecord[];
  activeMethods: PaymentMethodRecord[];
  methodsByCode: Map<string, PaymentMethodRecord>;
}

export async function fetchPaymentMethods(
  client: PaymentDbClientLike
): Promise<LoadedPaymentMethods> {
  const res = await client.listPaymentMethods();
  if (res.error) {
    throw res.error;
  }

  const allMethods = (res.data ?? [])
    .map(mapPaymentMethodRecord)
    .sort((a, b) => {
      const orderDiff = a.sortOrder - b.sortOrder;
      if (orderDiff !== 0) {
        return orderDiff;
      }
      return a.code.localeCompare(b.code);
    });

  const activeMethods = allMethods.filter((m) => m.isActive);
  const methodsByCode = new Map<string, PaymentMethodRecord>();
  for (const m of allMethods) {
    methodsByCode.set(m.code, m);
  }

  return { allMethods, activeMethods, methodsByCode };
}

export async function fetchPropertyPaymentSummaryTotals(
  client: PaymentDbClientLike,
  propertyId: string
): Promise<PropertyPaymentSummaryTotals> {
  const postedAmounts: number[] = [];
  const activeAllocatedAmounts: number[] = [];
  const unallocatedAdvanceAmounts: number[] = [];
  const reversedAmounts: number[] = [];

  let offset = 0;
  let pagesRead = 0;
  let isTruncated = false;

  while (pagesRead < SUMMARY_MAX_PAGES) {
    const pageRes = await client.listPaymentsForProperty(propertyId, {
      limit: SUMMARY_PAGE_SIZE,
      offset,
      statusFilter: 'all',
    });
    if (pageRes.error) {
      throw pageRes.error;
    }

    const pageRows = (pageRes.data ?? []).filter(
      (row) => row.property_id === propertyId
    );
    if (pageRows.length === 0) {
      break;
    }

    const pagePayments = pageRows.map(mapPaymentRecord);
    const postedPayments = pagePayments.filter((p) => p.status === 'posted');
    const postedIds = postedPayments.map((p) => p.id);

    let allocs: PersistedPaymentAllocation[] = [];
    if (postedIds.length > 0) {
      const allocRes = await client.listAllocationsForPaymentIds(
        propertyId,
        postedIds
      );
      if (allocRes.error) {
        throw allocRes.error;
      }
      allocs = (allocRes.data ?? [])
        .filter((a) => a.property_id === propertyId)
        .map(mapPaymentAllocationRecord);
    }

    for (const payment of pagePayments) {
      if (payment.status === 'posted') {
        const summary = computePaymentAllocationSummary(payment, allocs);
        postedAmounts.push(payment.amountPaise);
        activeAllocatedAmounts.push(summary.activeAllocatedPaise);
        unallocatedAdvanceAmounts.push(summary.unallocatedPaise);
      } else {
        reversedAmounts.push(payment.amountPaise);
      }
    }

    pagesRead += 1;
    offset += pageRows.length;

    if (pageRows.length < SUMMARY_PAGE_SIZE) {
      break;
    }

    if (pagesRead >= SUMMARY_MAX_PAGES) {
      isTruncated = true;
    }
  }

  return {
    postedTotalPaise: addPaiseSafe(postedAmounts),
    activeAllocatedTotalPaise: addPaiseSafe(activeAllocatedAmounts),
    unallocatedAdvanceTotalPaise: addPaiseSafe(unallocatedAdvanceAmounts),
    reversedTotalPaise: addPaiseSafe(reversedAmounts),
    postedCount: postedAmounts.length,
    reversedCount: reversedAmounts.length,
    totalPaymentCount: postedAmounts.length + reversedAmounts.length,
    isTruncated,
  };
}

export interface PropertyPaymentLedgerPageData {
  items: PaymentSummaryCardItem[];
  hasMore: boolean;
  nextOffset: number;
}

export async function fetchPropertyPaymentLedgerPage(
  client: PaymentDbClientLike,
  propertyId: string,
  options: {
    limit: number;
    offset: number;
    statusFilter?: PaymentStatus | 'all';
    methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  }
): Promise<PropertyPaymentLedgerPageData> {
  const limit = Math.max(1, Math.min(options.limit, 100));
  const offset = Math.max(0, options.offset);

  const [paymentsRes, methodsByCode] = await Promise.all([
    client.listPaymentsForProperty(propertyId, {
      limit: limit + 1,
      offset,
      statusFilter: options.statusFilter ?? 'all',
    }),
    options.methodsByCode
      ? Promise.resolve(options.methodsByCode)
      : fetchPaymentMethods(client).then((res) => res.methodsByCode),
  ]);

  if (paymentsRes.error) {
    throw paymentsRes.error;
  }

  const scopedRows = (paymentsRes.data ?? []).filter(
    (r) => r.property_id === propertyId
  );
  const hasMore = scopedRows.length > limit;
  const pageRows = scopedRows.slice(0, limit);
  const payments = pageRows.map(mapPaymentRecord);

  if (payments.length === 0) {
    return {
      items: [],
      hasMore: false,
      nextOffset: offset,
    };
  }

  const paymentIds = payments.map((p) => p.id);
  const reversedPaymentIds = payments
    .filter((p) => p.status === 'reversed')
    .map((p) => p.id);
  const stayIds = [...new Set(payments.map((p) => p.stayId))];
  const tenantIds = [...new Set(payments.map((p) => p.tenantId))];

  const [allocsRes, staysRes, tenantsRes, supersedingRes] = await Promise.all([
    client.listAllocationsForPaymentIds(propertyId, paymentIds),
    client.listStaysForIds(propertyId, stayIds),
    client.listTenantsByIds(propertyId, tenantIds),
    reversedPaymentIds.length > 0
      ? client.listSupersedingPaymentsForIds(propertyId, reversedPaymentIds)
      : Promise.resolve({ data: [] as PaymentDbRow[], error: null }),
  ]);

  throwFirstError([allocsRes, staysRes, tenantsRes, supersedingRes]);

  const allocations = (allocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId)
    .map(mapPaymentAllocationRecord);

  const periodIds = [...new Set(allocations.map((a) => a.billingPeriodId))];
  const periodsRes =
    periodIds.length > 0
      ? await client.listBillingPeriodsForIds(propertyId, periodIds)
      : { data: [] as PaymentBillingPeriodDbRow[], error: null };
  if (periodsRes.error) {
    throw periodsRes.error;
  }

  const periodsById = new Map<string, PersistedPaymentBillingPeriod>();
  for (const row of periodsRes.data ?? []) {
    if (row.property_id === propertyId) {
      periodsById.set(row.id, mapPaymentBillingPeriodRecord(row));
    }
  }

  const staysById = new Map<string, PaymentStayContextDbRow>();
  for (const row of staysRes.data ?? []) {
    if (row.property_id === propertyId) {
      staysById.set(row.id, row);
    }
  }

  const tenantsById = new Map<string, PaymentTenantSummaryDbRow>();
  for (const row of tenantsRes.data ?? []) {
    if (row.property_id === propertyId) {
      tenantsById.set(row.id, row);
    }
  }

  const supersedingIdByOriginalId = new Map<string, string>();
  for (const row of supersedingRes.data ?? []) {
    if (row.property_id === propertyId && row.supersedes_payment_id) {
      supersedingIdByOriginalId.set(row.supersedes_payment_id, row.id);
    }
  }

  const items = buildPaymentSummaryCardItems({
    payments,
    allocations,
    periodsById,
    methodsByCode,
    staysById,
    tenantsById,
    supersedingIdByOriginalId,
  });

  return {
    items,
    hasMore,
    nextOffset: offset + payments.length,
  };
}

export interface StayPaymentsBundleData {
  stays: PaymentStayContextDbRow[];
  selectedStayId: string | null;
  items: PaymentSummaryCardItem[];
  billingPeriods: PersistedPaymentBillingPeriod[];
  allocations: PersistedPaymentAllocation[];
  financialSummary: ReturnType<typeof summarizeStayFinancials> | null;
}

export async function fetchStayPaymentsBundle(
  client: PaymentDbClientLike,
  propertyId: string,
  tenantId: string,
  options: {
    stayId?: string | null;
    methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  } = {}
): Promise<StayPaymentsBundleData> {
  const [staysRes, tenantsRes, methodsByCode] = await Promise.all([
    client.listStaysForTenant(propertyId, tenantId),
    client.listTenantsByIds(propertyId, [tenantId]),
    options.methodsByCode
      ? Promise.resolve(options.methodsByCode)
      : fetchPaymentMethods(client).then((res) => res.methodsByCode),
  ]);

  throwFirstError([staysRes, tenantsRes]);

  const stays = (staysRes.data ?? []).filter(
    (s) => s.property_id === propertyId && s.tenant_id === tenantId
  );

  let selectedStay: PaymentStayContextDbRow | null = null;
  if (options.stayId) {
    selectedStay = stays.find((s) => s.id === options.stayId) ?? null;
  }
  if (!selectedStay) {
    selectedStay =
      stays.find((s) => s.status === 'active') ?? stays[0] ?? null;
  }

  if (!selectedStay) {
    return {
      stays,
      selectedStayId: null,
      items: [],
      billingPeriods: [],
      allocations: [],
      financialSummary: null,
    };
  }

  const stayId = selectedStay.id;
  const [paymentsRes, allocsRes, periodsRes] = await Promise.all([
    client.listPaymentsForStay(propertyId, stayId),
    client.listAllocationsForStay(propertyId, stayId),
    client.listBillingPeriodsForStay(propertyId, stayId),
  ]);

  throwFirstError([paymentsRes, allocsRes, periodsRes]);

  const payments = (paymentsRes.data ?? [])
    .filter((p) => p.property_id === propertyId && p.stay_id === stayId)
    .map(mapPaymentRecord);

  const allocations = (allocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId && a.stay_id === stayId)
    .map(mapPaymentAllocationRecord);

  const billingPeriods = (periodsRes.data ?? [])
    .filter((bp) => bp.property_id === propertyId && bp.stay_id === stayId)
    .map(mapPaymentBillingPeriodRecord)
    .sort((a, b) => {
      const startDiff = compareIsoDates(a.periodStart, b.periodStart);
      if (startDiff !== 0) {
        return startDiff;
      }
      if (a.status !== b.status) {
        return a.status === 'calculated' ? -1 : 1;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

  const reversedIds = payments
    .filter((p) => p.status === 'reversed')
    .map((p) => p.id);
  const supersedingRes =
    reversedIds.length > 0
      ? await client.listSupersedingPaymentsForIds(propertyId, reversedIds)
      : { data: [] as PaymentDbRow[], error: null };
  if (supersedingRes.error) {
    throw supersedingRes.error;
  }

  const supersedingIdByOriginalId = new Map<string, string>();
  for (const row of supersedingRes.data ?? []) {
    if (row.property_id === propertyId && row.supersedes_payment_id) {
      supersedingIdByOriginalId.set(row.supersedes_payment_id, row.id);
    }
  }

  const periodsById = new Map<string, PersistedPaymentBillingPeriod>();
  for (const period of billingPeriods) {
    periodsById.set(period.id, period);
  }

  const staysById = new Map<string, PaymentStayContextDbRow>();
  for (const s of stays) {
    staysById.set(s.id, s);
  }

  const tenantsById = new Map<string, PaymentTenantSummaryDbRow>();
  for (const t of tenantsRes.data ?? []) {
    if (t.property_id === propertyId) {
      tenantsById.set(t.id, t);
    }
  }

  const items = buildPaymentSummaryCardItems({
    payments,
    allocations,
    periodsById,
    methodsByCode,
    staysById,
    tenantsById,
    supersedingIdByOriginalId,
  });

  const financialSummary = summarizeStayFinancials({
    stayId,
    propertyId,
    periods: billingPeriods,
    payments,
    allocations,
  });

  return {
    stays,
    selectedStayId: stayId,
    items,
    billingPeriods,
    allocations,
    financialSummary,
  };
}

export async function fetchPaymentDetailBundle(
  client: PaymentDbClientLike,
  propertyId: string,
  paymentId: string,
  options: {
    canViewAuditLogs: boolean;
    methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  }
): Promise<PaymentDetailBundle | null> {
  const [paymentRes, methodsByCode] = await Promise.all([
    client.getPaymentById(propertyId, paymentId),
    options.methodsByCode
      ? Promise.resolve(options.methodsByCode)
      : fetchPaymentMethods(client).then((res) => res.methodsByCode),
  ]);

  if (paymentRes.error) {
    throw paymentRes.error;
  }

  if (!paymentRes.data || paymentRes.data.property_id !== propertyId) {
    return null;
  }

  const payment = mapPaymentRecord(paymentRes.data);

  const [
    allocsRes,
    stayRes,
    tenantsRes,
    stayPeriodsRes,
    stayPaymentsRes,
    stayAllocsRes,
    supersededRes,
    supersedingRes,
  ] = await Promise.all([
    client.listAllocationsForPaymentIds(propertyId, [payment.id]),
    client.getStayById(propertyId, payment.stayId),
    client.listTenantsByIds(propertyId, [payment.tenantId]),
    client.listBillingPeriodsForStay(propertyId, payment.stayId),
    client.listPaymentsForStay(propertyId, payment.stayId),
    client.listAllocationsForStay(propertyId, payment.stayId),
    payment.supersedesPaymentId
      ? safeLookupPayment(
          client.getPaymentById(propertyId, payment.supersedesPaymentId)
        )
      : Promise.resolve({ data: null, failed: false }),
    safeLookupPayment(
      client.getPaymentBySupersedesPaymentId(propertyId, payment.id)
    ),
  ]);

  throwFirstError([
    allocsRes,
    stayRes,
    tenantsRes,
    stayPeriodsRes,
    stayPaymentsRes,
    stayAllocsRes,
  ]);

  const allocations = (allocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId && a.payment_id === payment.id)
    .map(mapPaymentAllocationRecord);

  const stayPeriods = (stayPeriodsRes.data ?? [])
    .filter((bp) => bp.property_id === propertyId && bp.stay_id === payment.stayId)
    .map(mapPaymentBillingPeriodRecord)
    .sort((a, b) => compareIsoDates(a.periodStart, b.periodStart));

  const periodsById = new Map<string, PersistedPaymentBillingPeriod>();
  for (const bp of stayPeriods) {
    periodsById.set(bp.id, bp);
  }

  const stayPayments = (stayPaymentsRes.data ?? [])
    .filter((p) => p.property_id === propertyId && p.stay_id === payment.stayId)
    .map(mapPaymentRecord);

  const stayAllocations = (stayAllocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId && a.stay_id === payment.stayId)
    .map(mapPaymentAllocationRecord);

  const tenantRow = (tenantsRes.data ?? []).find(
    (t) => t.property_id === propertyId && t.id === payment.tenantId
  );

  const detailTenantsById = new Map<string, PaymentTenantSummaryDbRow>();
  if (tenantRow) {
    detailTenantsById.set(tenantRow.id, tenantRow);
  }

  let auditState: PaymentAuditLogsSectionState;
  if (!options.canViewAuditLogs) {
    auditState = {
      status: 'restricted',
      entries: [],
      errorMessage: null,
    };
  } else {
    try {
      const auditRes = await client.listFinancialAuditLogsForPayment(
        propertyId,
        payment.id,
        allocations.map((a) => a.id)
      );
      if (auditRes.error) {
        auditState = {
          status: 'error',
          entries: [],
          errorMessage: 'Unable to load payment audit entries right now.',
        };
      } else {
        const scopedAuditRows = sortAuditRowsDescending(
          (auditRes.data ?? []).filter((row) => row.property_id === propertyId)
        );
        auditState = {
          status: 'loaded',
          entries: sanitizeFinancialAuditLogRows(scopedAuditRows, {
            methodsByCode,
            tenantsById: detailTenantsById,
            periodsById,
          }),
          errorMessage: null,
        };
      }
    } catch {
      auditState = {
        status: 'error',
        entries: [],
        errorMessage: 'Unable to load payment audit entries right now.',
      };
    }
  }

  const stayRow =
    stayRes.data && stayRes.data.property_id === propertyId
      ? stayRes.data
      : null;

  const immediateSupersededError = supersededRes.failed;
  const immediateSupersedingError = supersedingRes.failed;

  const supersededPayment =
    !immediateSupersededError &&
    supersededRes.data &&
    supersededRes.data.property_id === propertyId
      ? mapPaymentRecord(supersededRes.data)
      : null;

  const supersedingPayment =
    !immediateSupersedingError &&
    supersedingRes.data &&
    supersedingRes.data.property_id === propertyId
      ? mapPaymentRecord(supersedingRes.data)
      : null;

  const lineageResult = await resolvePaymentLineageChain({
    client,
    propertyId,
    currentPayment: payment,
    immediateSuperseded: supersededPayment,
    immediateSuperseding: supersedingPayment,
    immediateSupersededError,
    immediateSupersedingError,
    stayPayments,
  });

  return {
    payment,
    method: methodsByCode.get(payment.paymentMethodCode) ?? null,
    tenantName: tenantRow?.full_name ?? 'Resident',
    tenantStatus: tenantRow?.status ?? 'active',
    stay: stayRow,
    allocations: buildAllocationDetails(allocations, periodsById),
    allocationSummary: computePaymentAllocationSummary(payment, allocations),
    billingPeriods: stayPeriods,
    stayFinancialSummary: summarizeStayFinancials({
      stayId: payment.stayId,
      propertyId,
      periods: stayPeriods,
      payments: stayPayments,
      allocations: stayAllocations,
    }),
    supersededPayment,
    supersedingPayment,
    lineageChain: lineageResult.lineageChain,
    lineageStatus: lineageResult.lineageStatus,
    lineageError: lineageResult.lineageError,
    auditState,
  };
}

export async function resolvePaymentLineageChain(params: {
  client: PaymentDbClientLike;
  propertyId: string;
  currentPayment: PersistedPayment;
  immediateSuperseded: PersistedPayment | null;
  immediateSuperseding: PersistedPayment | null;
  immediateSupersededError?: boolean;
  immediateSupersedingError?: boolean;
  stayPayments?: readonly PersistedPayment[];
}): Promise<{
  lineageChain: PaymentLineageNode[];
  lineageStatus: 'complete' | 'partial';
  lineageError: string | null;
}> {
  const {
    client,
    propertyId,
    currentPayment,
    immediateSuperseded,
    immediateSuperseding,
    immediateSupersededError = false,
    immediateSupersedingError = false,
  } = params;

  const byId = new Map<string, PersistedPayment>();
  const bySupersedesId = new Map<string, PersistedPayment>();
  for (const row of params.stayPayments ?? []) {
    if (row.propertyId === propertyId) {
      byId.set(row.id, row);
      if (row.supersedesPaymentId) {
        bySupersedesId.set(row.supersedesPaymentId, row);
      }
    }
  }

  const visited = new Set<string>([currentPayment.id]);
  const ancestors: PersistedPayment[] = [];
  const descendants: PersistedPayment[] = [];
  let lineageStatus: 'complete' | 'partial' = 'complete';
  let lineageError: string | null = null;

  const markPartial = (msg: string) => {
    lineageStatus = 'partial';
    if (!lineageError) {
      lineageError = msg;
    }
  };

  // Walk backwards from currentPayment -> oldest ancestor
  let backCursor: PersistedPayment | null = null;
  if (immediateSupersededError) {
    markPartial('Could not load earlier replacement history.');
  } else if (immediateSuperseded && immediateSuperseded.propertyId === propertyId) {
    if (visited.has(immediateSuperseded.id)) {
      markPartial('Detected a circular replacement reference while loading history.');
    } else {
      visited.add(immediateSuperseded.id);
      ancestors.unshift(immediateSuperseded);
      backCursor = immediateSuperseded;
    }
  } else if (currentPayment.supersedesPaymentId) {
    markPartial('Could not load the superseded parent payment.');
  }

  while (backCursor && backCursor.supersedesPaymentId) {
    if (ancestors.length >= MAX_LINEAGE_HOPS) {
      markPartial('Replacement history exceeded maximum display depth.');
      break;
    }

    const parentId = backCursor.supersedesPaymentId;
    if (visited.has(parentId)) {
      markPartial('Detected a circular replacement reference while loading history.');
      break;
    }

    let parentPayment = byId.get(parentId) ?? null;
    if (!parentPayment) {
      try {
        const res = await client.getPaymentById(propertyId, parentId);
        if (res.error) {
          markPartial('Could not load earlier replacement history.');
          break;
        }
        if (!res.data || res.data.property_id !== propertyId) {
          markPartial('An earlier payment in this replacement chain could not be loaded.');
          break;
        }
        parentPayment = mapPaymentRecord(res.data);
      } catch {
        markPartial('Could not load earlier replacement history.');
        break;
      }
    }

    if (visited.has(parentPayment.id)) {
      markPartial('Detected a circular replacement reference while loading history.');
      break;
    }

    visited.add(parentPayment.id);
    ancestors.unshift(parentPayment);
    backCursor = parentPayment;
  }

  // Walk forwards from currentPayment -> newest descendant
  let forwardCursor: PersistedPayment | null = null;
  if (immediateSupersedingError) {
    markPartial('Could not load newer replacement history.');
  } else if (immediateSuperseding && immediateSuperseding.propertyId === propertyId) {
    if (visited.has(immediateSuperseding.id)) {
      markPartial('Detected a circular replacement reference while loading history.');
    } else {
      visited.add(immediateSuperseding.id);
      descendants.push(immediateSuperseding);
      forwardCursor = immediateSuperseding;
    }
  }

  while (forwardCursor) {
    if (descendants.length >= MAX_LINEAGE_HOPS) {
      markPartial('Replacement history exceeded maximum display depth.');
      break;
    }

    let childPayment = bySupersedesId.get(forwardCursor.id) ?? null;
    if (!childPayment) {
      try {
        const res = await client.getPaymentBySupersedesPaymentId(
          propertyId,
          forwardCursor.id
        );
        if (res.error) {
          markPartial('Could not load newer replacement history.');
          break;
        }
        if (!res.data || res.data.property_id !== propertyId) {
          break;
        }
        childPayment = mapPaymentRecord(res.data);
      } catch {
        markPartial('Could not load newer replacement history.');
        break;
      }
    }

    if (visited.has(childPayment.id)) {
      markPartial('Detected a circular replacement reference while loading history.');
      break;
    }

    visited.add(childPayment.id);
    descendants.push(childPayment);
    forwardCursor = childPayment;
  }

  const ordered = [...ancestors, currentPayment, ...descendants];
  const lineageChain: PaymentLineageNode[] = ordered.map((node, index) => ({
    payment: node,
    stepIndex: index,
    isCurrent: node.id === currentPayment.id,
    relationshipToCurrent:
      index < ancestors.length
        ? 'ancestor'
        : index === ancestors.length
          ? 'current'
          : 'descendant',
  }));

  return {
    lineageChain,
    lineageStatus,
    lineageError,
  };
}

function allocationsEqualCanonical(
  persistedAllocations: readonly PersistedPaymentAllocation[],
  expectedAllocations: readonly NormalizedPaymentAllocationItem[] | null
): boolean {
  const actualActive = normalizeAllocationListForComparison(
    persistedAllocations
      .filter((a) => a.status === 'active')
      .map((a) => ({
        billing_period_id: a.billingPeriodId,
        amount_paise: a.amountPaise,
      }))
  );
  const expected = normalizeAllocationListForComparison(expectedAllocations);

  if (actualActive.length !== expected.length) {
    return false;
  }

  for (let i = 0; i < actualActive.length; i += 1) {
    const a = actualActive[i];
    const b = expected[i];
    if (
      a.billing_period_id !== b.billing_period_id ||
      a.amount_paise !== b.amount_paise
    ) {
      return false;
    }
  }
  return true;
}

export type ReconcileRecordedPaymentResult =
  | { status: 'matched'; paymentId: string; payment: PersistedPayment }
  | {
      status: 'payload_mismatch';
      existingPaymentId: string;
      existingPayment: PersistedPayment;
    }
  | { status: 'not_found' };

/**
 * Queries by (propertyId, idempotencyKey) and compares authoritative persisted
 * payment + allocation rows against the submitted payload fields.
 */
export async function reconcileRecordedPaymentByIdempotencyKey(
  client: PaymentDbClientLike,
  propertyId: string,
  expected: {
    idempotencyKey: string;
    stayId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: readonly NormalizedPaymentAllocationItem[] | null;
  }
): Promise<ReconcileRecordedPaymentResult> {
  const res = await client.getPaymentByIdempotencyKey(
    propertyId,
    expected.idempotencyKey
  );
  if (res.error) {
    throw res.error;
  }
  if (!res.data || res.data.property_id !== propertyId) {
    return { status: 'not_found' };
  }

  const payment = mapPaymentRecord(res.data);
  const allocsRes = await client.listAllocationsForPaymentIds(propertyId, [
    payment.id,
  ]);
  if (allocsRes.error) {
    throw allocsRes.error;
  }
  const persistedAllocs = (allocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId && a.payment_id === payment.id)
    .map(mapPaymentAllocationRecord);

  const fieldsMatch =
    payment.stayId === expected.stayId &&
    payment.paymentDate === expected.paymentDate &&
    payment.amountPaise === expected.amountPaise &&
    payment.paymentMethodCode === expected.paymentMethodCode &&
    payment.reference === expected.reference &&
    payment.notes === expected.notes &&
    allocationsEqualCanonical(persistedAllocs, expected.allocations);

  if (fieldsMatch) {
    return {
      status: 'matched',
      paymentId: payment.id,
      payment,
    };
  }

  return {
    status: 'payload_mismatch',
    existingPaymentId: payment.id,
    existingPayment: payment,
  };
}

export type ReconcileAllocatePairResult =
  | {
      status: 'matched';
      allocationId: string;
      allocation: PersistedPaymentAllocation;
    }
  | {
      status: 'amount_mismatch';
      allocationId: string;
      allocation: PersistedPaymentAllocation;
    }
  | { status: 'not_found' };

export async function reconcileActivePairAllocation(
  client: PaymentDbClientLike,
  propertyId: string,
  expected: {
    paymentId: string;
    billingPeriodId: string;
    amountPaise: number;
  }
): Promise<ReconcileAllocatePairResult> {
  const res = await client.listAllocationsForPaymentIds(propertyId, [
    expected.paymentId,
  ]);
  if (res.error) {
    throw res.error;
  }

  const activeMatch = (res.data ?? [])
    .filter(
      (a) =>
        a.property_id === propertyId &&
        a.payment_id === expected.paymentId &&
        a.billing_period_id === expected.billingPeriodId &&
        a.status === 'active'
    )
    .map(mapPaymentAllocationRecord)[0];

  if (!activeMatch) {
    return { status: 'not_found' };
  }

  if (activeMatch.amountPaise === expected.amountPaise) {
    return {
      status: 'matched',
      allocationId: activeMatch.id,
      allocation: activeMatch,
    };
  }

  return {
    status: 'amount_mismatch',
    allocationId: activeMatch.id,
    allocation: activeMatch,
  };
}

export type ReconcileAllocationReversalResult =
  | { status: 'reversed'; allocation: PersistedPaymentAllocation }
  | { status: 'still_active'; allocation: PersistedPaymentAllocation }
  | { status: 'not_found' };

export async function reconcileAllocationReversal(
  client: PaymentDbClientLike,
  propertyId: string,
  allocationId: string
): Promise<ReconcileAllocationReversalResult> {
  const res = await client.getAllocationById(propertyId, allocationId);
  if (res.error) {
    throw res.error;
  }
  if (!res.data || res.data.property_id !== propertyId) {
    return { status: 'not_found' };
  }
  const allocation = mapPaymentAllocationRecord(res.data);
  if (allocation.status === 'reversed') {
    return { status: 'reversed', allocation };
  }
  return { status: 'still_active', allocation };
}

export type ReconcilePaymentReversalResult =
  | { status: 'reversed'; payment: PersistedPayment }
  | {
      status: 'posted_with_active_allocations';
      payment: PersistedPayment;
      remainingActiveAllocationCount: number;
    }
  | { status: 'posted_no_active_allocations'; payment: PersistedPayment }
  | { status: 'not_found' };

export async function reconcilePaymentReversal(
  client: PaymentDbClientLike,
  propertyId: string,
  paymentId: string
): Promise<ReconcilePaymentReversalResult> {
  const [payRes, allocRes] = await Promise.all([
    client.getPaymentById(propertyId, paymentId),
    client.listAllocationsForPaymentIds(propertyId, [paymentId]),
  ]);

  throwFirstError([payRes, allocRes]);

  if (!payRes.data || payRes.data.property_id !== propertyId) {
    return { status: 'not_found' };
  }

  const payment = mapPaymentRecord(payRes.data);
  if (payment.status === 'reversed') {
    return { status: 'reversed', payment };
  }

  const activeCount = (allocRes.data ?? []).filter(
    (a) =>
      a.property_id === propertyId &&
      a.payment_id === payment.id &&
      a.status === 'active'
  ).length;

  if (activeCount > 0) {
    return {
      status: 'posted_with_active_allocations',
      payment,
      remainingActiveAllocationCount: activeCount,
    };
  }

  return {
    status: 'posted_no_active_allocations',
    payment,
  };
}

export type ReconcileReplacementPaymentResult =
  | { status: 'matched'; paymentId: string; payment: PersistedPayment }
  | {
      status: 'conflict';
      existingPaymentId: string;
      existingPayment: PersistedPayment;
    }
  | { status: 'not_found' };

export async function reconcileReplacementPayment(
  client: PaymentDbClientLike,
  propertyId: string,
  expected: {
    supersedesPaymentId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: readonly NormalizedPaymentAllocationItem[] | null;
  }
): Promise<ReconcileReplacementPaymentResult> {
  const res = await client.getPaymentBySupersedesPaymentId(
    propertyId,
    expected.supersedesPaymentId
  );
  if (res.error) {
    throw res.error;
  }
  if (!res.data || res.data.property_id !== propertyId) {
    return { status: 'not_found' };
  }

  const payment = mapPaymentRecord(res.data);
  const allocsRes = await client.listAllocationsForPaymentIds(propertyId, [
    payment.id,
  ]);
  if (allocsRes.error) {
    throw allocsRes.error;
  }
  const persistedAllocs = (allocsRes.data ?? [])
    .filter((a) => a.property_id === propertyId && a.payment_id === payment.id)
    .map(mapPaymentAllocationRecord);

  const fieldsMatch =
    payment.supersedesPaymentId === expected.supersedesPaymentId &&
    payment.paymentDate === expected.paymentDate &&
    payment.amountPaise === expected.amountPaise &&
    payment.paymentMethodCode === expected.paymentMethodCode &&
    payment.reference === expected.reference &&
    payment.notes === expected.notes &&
    allocationsEqualCanonical(persistedAllocs, expected.allocations);

  if (fieldsMatch) {
    return {
      status: 'matched',
      paymentId: payment.id,
      payment,
    };
  }

  return {
    status: 'conflict',
    existingPaymentId: payment.id,
    existingPayment: payment,
  };
}

export interface PropertyAuditHistoryPageData {
  items: SanitizedAuditHistoryItem[];
  hasMore: boolean;
  nextCursor: FinancialAuditCursor | null;
}

export async function fetchPropertyAuditHistoryPage(
  client: PaymentDbClientLike,
  propertyId: string,
  options: {
    limit: number;
    category?: FinancialAuditEventCategory;
    cursor?: FinancialAuditCursor | null;
    methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  }
): Promise<PropertyAuditHistoryPageData> {
  if (!isValidUuid(propertyId)) {
    throw {
      code: '22P02',
      message: 'Invalid property identifier for financial audit history.',
    };
  }

  const category = options.category ?? 'all';
  if (!isValidAuditCategory(category)) {
    throw {
      code: '22023',
      message: 'Invalid financial audit category filter.',
    };
  }

  let validatedCursor: FinancialAuditCursor | null = null;
  if (options.cursor !== undefined && options.cursor !== null) {
    const cursorCheck = validateAuditCursor(options.cursor);
    if (!cursorCheck.ok) {
      throw {
        code: '22023',
        message: cursorCheck.error,
      };
    }
    validatedCursor = cursorCheck.cursor;
  }

  const limit = Math.max(1, Math.min(Math.trunc(options.limit), 100));

  const [auditRes, methodsByCode] = await Promise.all([
    client.listFinancialAuditLogsForProperty(propertyId, {
      limit: limit + 1,
      category,
      cursor: validatedCursor,
    }),
    options.methodsByCode
      ? Promise.resolve(options.methodsByCode)
      : fetchPaymentMethods(client)
          .then((res) => res.methodsByCode)
          .catch(() => new Map<string, PaymentMethodRecord>()),
  ]);

  if (auditRes.error) {
    throw auditRes.error;
  }

  const allowedEntityTypes =
    category === 'all' ? null : new Set(getEntityTypesForAuditCategory(category));

  const scopedRows = sortAuditRowsDescending(
    (auditRes.data ?? []).filter(
      (row) =>
        row.property_id === propertyId &&
        (!allowedEntityTypes || allowedEntityTypes.has(row.entity_type))
    )
  );

  const hasMore = scopedRows.length > limit;
  const pageRows = scopedRows.slice(0, limit);
  const lastRow =
    hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
  const nextCursor: FinancialAuditCursor | null = lastRow
    ? { createdAt: lastRow.created_at, id: lastRow.id }
    : null;

  if (pageRows.length === 0) {
    return {
      items: [],
      hasMore: false,
      nextCursor: null,
    };
  }

  const tenantIds = [
    ...new Set(
      pageRows
        .map((row) => row.tenant_id)
        .filter((id) => typeof id === 'string' && isValidUuid(id))
    ),
  ];

  const periodIdSet = new Set<string>();
  for (const row of pageRows) {
    if (
      row.entity_type === 'payment_allocation' ||
      row.entity_type === 'billing_period'
    ) {
      const ctx = extractAllowlistedAuditContext({
        entityType: row.entity_type,
        action: row.action,
        rowReason: row.reason,
        rowAmountPaise: row.amount_paise,
        rowBillingPeriodId: row.billing_period_id,
        beforeData: row.before_data,
        afterData: row.after_data,
      });
      if (ctx.billingPeriodId && isValidUuid(ctx.billingPeriodId)) {
        periodIdSet.add(ctx.billingPeriodId);
      } else if (
        row.entity_type === 'billing_period' &&
        (!ctx.periodStart || !ctx.periodEndExclusive) &&
        isValidUuid(row.entity_id)
      ) {
        periodIdSet.add(row.entity_id);
      }
    }
  }
  const periodIds = [...periodIdSet];

  const [tenantsRes, periodsRes] = await Promise.all([
    tenantIds.length > 0
      ? client
          .listTenantsByIds(propertyId, tenantIds)
          .catch(() => ({ data: null, error: null }))
      : Promise.resolve({ data: [] as PaymentTenantSummaryDbRow[], error: null }),
    periodIds.length > 0
      ? client
          .listBillingPeriodsForIds(propertyId, periodIds)
          .catch(() => ({ data: null, error: null }))
      : Promise.resolve({ data: [] as PaymentBillingPeriodDbRow[], error: null }),
  ]);

  const tenantsById = new Map<string, PaymentTenantSummaryDbRow>();
  if (!tenantsRes.error) {
    for (const row of tenantsRes.data ?? []) {
      if (row.property_id === propertyId) {
        tenantsById.set(row.id, row);
      }
    }
  }

  const periodsById = new Map<string, PersistedPaymentBillingPeriod>();
  if (!periodsRes.error) {
    for (const row of periodsRes.data ?? []) {
      if (row.property_id === propertyId) {
        periodsById.set(row.id, mapPaymentBillingPeriodRecord(row));
      }
    }
  }

  return {
    items: sanitizeFinancialAuditLogRows(pageRows, {
      methodsByCode,
      tenantsById,
      periodsById,
    }),
    hasMore,
    nextCursor,
  };
}

