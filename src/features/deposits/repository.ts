import { sanitizeFinancialAuditLogRows } from '@/features/payments/audit-history';
import { mapPaymentMethodRecord } from '@/features/payments/repository';
import type { PaymentMethodRecord } from '@/features/payments/types';
import type { TenantStayStatus } from '@/features/tenants/types';

import {
  computeDepositBalanceSummary,
  computePropertyDepositSummaryTotals,
} from './balance';
import { classifyAndMapDepositError } from './errors';
import type {
  DepositAuditLogsSectionState,
  DepositDbClientLike,
  DepositDetailBundle,
  DepositStayContextDbRow,
  DepositStaySummary,
  DepositStatusFilter,
  DepositTenantSummaryDbRow,
  DepositTransactionStatusFilter,
  DepositTransactionTypeFilter,
  NormalizedCreateSecurityDepositInput,
  NormalizedRecordDepositReceiptInput,
  PersistedDepositTransaction,
  PersistedSecurityDeposit,
  PropertyDepositCardItem,
  PropertyDepositSummaryTotals,
  SecurityDepositDbRow,
  SecurityDepositStatus,
  SecurityDepositTransactionDbRow,
  SecurityDepositTransactionStatus,
  SecurityDepositTransactionType,
  StayDepositSectionState,
  StayWithoutDepositOption,
} from './types';

export const DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE = 25;
export const DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE = 25;
const SUMMARY_FETCH_CAP = 500;

export function mapSecurityDepositRow(
  row: SecurityDepositDbRow
): PersistedSecurityDeposit {
  const status: SecurityDepositStatus =
    row.status === 'settled' ? 'settled' : 'open';

  return {
    id: row.id,
    propertyId: row.property_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    expectedAmountPaise: row.expected_amount_paise,
    status,
    notes: row.notes,
    settledAt: row.settled_at,
    settledBy: row.settled_by,
    settlementNotes: row.settlement_notes,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapDepositTransactionRow(
  row: SecurityDepositTransactionDbRow
): PersistedDepositTransaction {
  const transactionType: SecurityDepositTransactionType =
    row.transaction_type === 'deduction'
      ? 'deduction'
      : row.transaction_type === 'refund'
        ? 'refund'
        : 'receipt';

  const status: SecurityDepositTransactionStatus =
    row.status === 'reversed' ? 'reversed' : 'posted';

  return {
    id: row.id,
    depositId: row.deposit_id,
    propertyId: row.property_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    transactionType,
    transactionDate: row.transaction_date,
    amountPaise: row.amount_paise,
    paymentMethodCode: row.payment_method_code,
    reference: row.reference,
    reason: row.reason,
    status,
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

function mapStaySummary(row: DepositStayContextDbRow): DepositStaySummary {
  const status: TenantStayStatus =
    row.status === 'vacated'
      ? 'vacated'
      : row.status === 'transferred'
        ? 'transferred'
        : 'active';

  return {
    id: row.id,
    propertyId: row.property_id,
    tenantId: row.tenant_id,
    bedId: row.bed_id,
    previousStayId: row.previous_stay_id,
    checkInDate: row.check_in_date,
    checkOutDate: row.check_out_date,
    status,
    location: null,
  };
}

function buildMethodsByCodeMap(
  methods: readonly PaymentMethodRecord[]
): Record<string, PaymentMethodRecord> {
  const map: Record<string, PaymentMethodRecord> = {};
  for (const m of methods) {
    map[m.code] = m;
  }
  return map;
}

export async function fetchDepositPaymentMethods(
  client: DepositDbClientLike
): Promise<PaymentMethodRecord[]> {
  const res = await client.listPaymentMethods();
  if (res.error) {
    throw res.error;
  }
  return (res.data ?? []).map(mapPaymentMethodRecord);
}

export async function fetchPropertyDepositsOverviewPage(
  client: DepositDbClientLike,
  propertyId: string,
  options: {
    statusFilter: DepositStatusFilter;
    offset: number;
    limit?: number;
    includeSummary?: boolean;
  }
): Promise<{
  items: PropertyDepositCardItem[];
  hasMore: boolean;
  nextOffset: number;
  summary: PropertyDepositSummaryTotals | null;
}> {
  const pageSize = Math.max(
    1,
    Math.min(options.limit ?? DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE, 100)
  );
  const safeOffset = Math.max(0, options.offset);

  const pageRes = await client.listDepositsForProperty(propertyId, {
    statusFilter: options.statusFilter,
    limit: pageSize + 1,
    offset: safeOffset,
  });
  if (pageRes.error) {
    throw pageRes.error;
  }

  const rawRows = pageRes.data ?? [];
  const hasMore = rawRows.length > pageSize;
  const slicedRows = hasMore ? rawRows.slice(0, pageSize) : rawRows;
  const pageDeposits = slicedRows.map(mapSecurityDepositRow);

  let allPropertyDeposits: PersistedSecurityDeposit[] = [];
  let isTruncated = false;

  if (options.includeSummary) {
    const allRes = await client.listAllDepositsForProperty(propertyId);
    if (allRes.error) {
      throw allRes.error;
    }
    const allRows = allRes.data ?? [];
    isTruncated = allRows.length >= SUMMARY_FETCH_CAP;
    allPropertyDeposits = allRows.map(mapSecurityDepositRow);
  }

  const txDepositIds = Array.from(
    new Set([
      ...pageDeposits.map((d) => d.id),
      ...allPropertyDeposits.map((d) => d.id),
    ])
  );
  const stayIds = Array.from(new Set(pageDeposits.map((d) => d.stayId)));
  const tenantIds = Array.from(new Set(pageDeposits.map((d) => d.tenantId)));

  const [txnsRes, staysRes, tenantsRes] = await Promise.all([
    txDepositIds.length > 0
      ? client.listDepositTransactionsForDeposits(propertyId, txDepositIds)
      : Promise.resolve({ data: [], error: null }),
    stayIds.length > 0
      ? client.listStaysByIds(propertyId, stayIds)
      : Promise.resolve({ data: [], error: null }),
    tenantIds.length > 0
      ? client.listTenantsByIds(propertyId, tenantIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (txnsRes.error) {
    throw txnsRes.error;
  }
  if (staysRes.error) {
    throw staysRes.error;
  }
  if (tenantsRes.error) {
    throw tenantsRes.error;
  }

  const txnsByDeposit = new Map<string, PersistedDepositTransaction[]>();
  for (const row of txnsRes.data ?? []) {
    const mapped = mapDepositTransactionRow(row);
    const list = txnsByDeposit.get(mapped.depositId) ?? [];
    list.push(mapped);
    txnsByDeposit.set(mapped.depositId, list);
  }

  const stayMap = new Map<string, DepositStaySummary>();
  for (const row of staysRes.data ?? []) {
    stayMap.set(row.id, mapStaySummary(row));
  }

  const tenantMap = new Map<string, DepositTenantSummaryDbRow>();
  for (const row of tenantsRes.data ?? []) {
    tenantMap.set(row.id, row);
  }

  const items: PropertyDepositCardItem[] = pageDeposits.map((deposit) => {
    const tenant = tenantMap.get(deposit.tenantId);
    const txns = txnsByDeposit.get(deposit.id) ?? [];
    return {
      deposit,
      tenantName: tenant?.full_name ?? 'Resident',
      tenantStatus: tenant?.status === 'archived' ? 'archived' : 'active',
      stay: stayMap.get(deposit.stayId) ?? null,
      balance: computeDepositBalanceSummary({ deposit, transactions: txns }),
    };
  });

  let summary: PropertyDepositSummaryTotals | null = null;
  if (options.includeSummary) {
    const summaryPairs = allPropertyDeposits.map((deposit) => ({
      deposit,
      balance: computeDepositBalanceSummary({
        deposit,
        transactions: txnsByDeposit.get(deposit.id) ?? [],
      }),
    }));
    summary = computePropertyDepositSummaryTotals({
      items: summaryPairs,
      isTruncated,
    });
  }

  return {
    items,
    hasMore,
    nextOffset: safeOffset + items.length,
    summary,
  };
}

export async function fetchDepositTransactionHistoryPage(
  client: DepositDbClientLike,
  propertyId: string,
  depositId: string,
  options: {
    typeFilter: DepositTransactionTypeFilter;
    statusFilter: DepositTransactionStatusFilter;
    offset: number;
    limit?: number;
  }
): Promise<{
  transactions: PersistedDepositTransaction[];
  hasMore: boolean;
  nextOffset: number;
}> {
  const pageSize = Math.max(
    1,
    Math.min(options.limit ?? DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE, 100)
  );
  const safeOffset = Math.max(0, options.offset);

  const res = await client.listDepositTransactionsForDeposit(
    propertyId,
    depositId,
    {
      typeFilter: options.typeFilter,
      statusFilter: options.statusFilter,
      limit: pageSize + 1,
      offset: safeOffset,
    }
  );
  if (res.error) {
    throw res.error;
  }

  const rawRows = res.data ?? [];
  const hasMore = rawRows.length > pageSize;
  const sliced = hasMore ? rawRows.slice(0, pageSize) : rawRows;
  const transactions = sliced.map(mapDepositTransactionRow);

  return {
    transactions,
    hasMore,
    nextOffset: safeOffset + transactions.length,
  };
}

export async function fetchDepositDetailBundle(
  client: DepositDbClientLike,
  propertyId: string,
  depositId: string,
  options: {
    canViewAuditReports: boolean;
    methods?: readonly PaymentMethodRecord[];
  }
): Promise<DepositDetailBundle | null> {
  const depositRes = await client.getDepositById(propertyId, depositId);
  if (depositRes.error) {
    throw depositRes.error;
  }
  if (!depositRes.data) {
    return null;
  }

  const deposit = mapSecurityDepositRow(depositRes.data);

  const [txnsRes, staysRes, tenantsRes, methods] = await Promise.all([
    client.listDepositTransactionsForDeposit(propertyId, deposit.id),
    client.listStaysByIds(propertyId, [deposit.stayId]),
    client.listTenantsByIds(propertyId, [deposit.tenantId]),
    options.methods
      ? Promise.resolve([...options.methods])
      : fetchDepositPaymentMethods(client),
  ]);

  if (txnsRes.error) {
    throw txnsRes.error;
  }
  if (staysRes.error) {
    throw staysRes.error;
  }
  if (tenantsRes.error) {
    throw tenantsRes.error;
  }

  const transactions = (txnsRes.data ?? []).map(mapDepositTransactionRow);
  const stayRow = staysRes.data?.[0];
  const tenantRow = tenantsRes.data?.[0];
  const methodsByCode = buildMethodsByCodeMap(methods);

  let auditLogs: DepositAuditLogsSectionState = {
    status: 'hidden',
    items: [],
    errorMessage: null,
  };

  if (options.canViewAuditReports) {
    try {
      const auditRes = await client.listAuditLogsForDeposit(
        propertyId,
        deposit.id,
        transactions.map((t) => t.id)
      );
      if (auditRes.error) {
        auditLogs = {
          status: 'error',
          items: [],
          errorMessage: classifyAndMapDepositError(
            auditRes.error,
            'load_audit_logs'
          ).message,
        };
      } else {
        const tenantsById = new Map<
          string,
          {
            id: string;
            property_id: string;
            full_name: string;
            status: 'active' | 'archived';
          }
        >();
        if (tenantRow) {
          tenantsById.set(tenantRow.id, {
            id: tenantRow.id,
            property_id: tenantRow.property_id,
            full_name: tenantRow.full_name,
            status: tenantRow.status === 'archived' ? 'archived' : 'active',
          });
        }
        const methodsMap = new Map(methods.map((m) => [m.code, m]));
        const items = sanitizeFinancialAuditLogRows(auditRes.data ?? [], {
          tenantsById,
          methodsByCode: methodsMap,
        });
        auditLogs = {
          status: 'ready',
          items,
          errorMessage: null,
        };
      }
    } catch (err) {
      auditLogs = {
        status: 'error',
        items: [],
        errorMessage: classifyAndMapDepositError(err, 'load_audit_logs')
          .message,
      };
    }
  }

  return {
    deposit,
    tenantName: tenantRow?.full_name ?? 'Resident',
    tenantPhoneE164: tenantRow?.phone_e164 ?? null,
    tenantStatus: tenantRow?.status === 'archived' ? 'archived' : 'active',
    stay: stayRow ? mapStaySummary(stayRow) : null,
    balance: computeDepositBalanceSummary({ deposit, transactions }),
    transactions,
    methodsByCode,
    auditLogs,
  };
}

export async function fetchStayDepositBundle(
  client: DepositDbClientLike,
  propertyId: string,
  stayId: string,
  options?: { methods?: readonly PaymentMethodRecord[] }
): Promise<Omit<
  StayDepositSectionState,
  'loadStatus' | 'isRefreshing' | 'loadError'
>> {
  const [depositRes, methods] = await Promise.all([
    client.getDepositByStayId(propertyId, stayId),
    options?.methods
      ? Promise.resolve([...options.methods])
      : fetchDepositPaymentMethods(client),
  ]);

  if (depositRes.error) {
    throw depositRes.error;
  }

  const methodsByCode = buildMethodsByCodeMap(methods);

  if (!depositRes.data) {
    return {
      propertyId,
      stayId,
      deposit: null,
      balance: null,
      transactions: [],
      methodsByCode,
    };
  }

  const deposit = mapSecurityDepositRow(depositRes.data);
  const txnsRes = await client.listDepositTransactionsForDeposit(
    propertyId,
    deposit.id
  );
  if (txnsRes.error) {
    throw txnsRes.error;
  }

  const transactions = (txnsRes.data ?? []).map(mapDepositTransactionRow);
  const balance = computeDepositBalanceSummary({ deposit, transactions });

  return {
    propertyId,
    stayId,
    deposit,
    balance,
    transactions,
    methodsByCode,
  };
}

export async function fetchActiveStaysWithoutDeposit(
  client: DepositDbClientLike,
  propertyId: string
): Promise<StayWithoutDepositOption[]> {
  const [staysRes, depositsRes] = await Promise.all([
    client.listActiveStaysForProperty(propertyId),
    client.listAllDepositsForProperty(propertyId),
  ]);

  if (staysRes.error) {
    throw staysRes.error;
  }
  if (depositsRes.error) {
    throw depositsRes.error;
  }

  const stayIdsWithDeposit = new Set(
    (depositsRes.data ?? []).map((d) => d.stay_id)
  );
  const eligibleStays = (staysRes.data ?? []).filter(
    (s) => s.status === 'active' && !stayIdsWithDeposit.has(s.id)
  );

  if (eligibleStays.length === 0) {
    return [];
  }

  const tenantIds = Array.from(new Set(eligibleStays.map((s) => s.tenant_id)));
  const tenantsRes = await client.listTenantsByIds(propertyId, tenantIds);
  if (tenantsRes.error) {
    throw tenantsRes.error;
  }

  const tenantById = new Map<string, DepositTenantSummaryDbRow>();
  for (const t of tenantsRes.data ?? []) {
    tenantById.set(t.id, t);
  }

  return eligibleStays
    .map((stay) => {
      const tenant = tenantById.get(stay.tenant_id);
      return {
        stayId: stay.id,
        propertyId: stay.property_id,
        tenantId: stay.tenant_id,
        tenantName: tenant?.full_name ?? 'Resident',
        tenantPhoneE164: tenant?.phone_e164 ?? null,
        bedId: stay.bed_id,
        checkInDate: stay.check_in_date,
        status: 'active' as const,
      };
    })
    .sort((a, b) => {
      const cmp = a.tenantName.localeCompare(b.tenantName, 'en-IN', {
        sensitivity: 'base',
      });
      return cmp !== 0 ? cmp : a.stayId.localeCompare(b.stayId);
    });
}

// ----------------------------------------------------------------------------
// Safe Reconciliation Helpers (Strictly ONLY for safely reconcilable RPCs)
// ----------------------------------------------------------------------------

export type DepositCreationReconciliationResult =
  | { status: 'matched'; deposit: PersistedSecurityDeposit }
  | { status: 'conflict'; deposit: PersistedSecurityDeposit }
  | { status: 'not_found' };

export async function reconcileCreatedDepositByStay(
  client: DepositDbClientLike,
  propertyId: string,
  submitted: NormalizedCreateSecurityDepositInput
): Promise<DepositCreationReconciliationResult> {
  const res = await client.getDepositByStayId(propertyId, submitted.stayId);
  if (res.error) {
    throw res.error;
  }
  if (!res.data) {
    return { status: 'not_found' };
  }

  const existing = mapSecurityDepositRow(res.data);
  const expectedMatches =
    existing.expectedAmountPaise === submitted.expectedAmountPaise;
  const notesMatch = (existing.notes ?? null) === (submitted.notes ?? null);

  if (expectedMatches && notesMatch) {
    return { status: 'matched', deposit: existing };
  }

  return { status: 'conflict', deposit: existing };
}

export type DepositReceiptReconciliationResult =
  | { status: 'matched'; transaction: PersistedDepositTransaction }
  | { status: 'mismatch'; transaction: PersistedDepositTransaction }
  | { status: 'not_found' };

export async function reconcileDepositReceiptByIdempotencyKey(
  client: DepositDbClientLike,
  propertyId: string,
  submitted: NormalizedRecordDepositReceiptInput
): Promise<DepositReceiptReconciliationResult> {
  const res = await client.getDepositTransactionByIdempotencyKey(
    propertyId,
    submitted.idempotencyKey
  );
  if (res.error) {
    throw res.error;
  }
  if (!res.data) {
    return { status: 'not_found' };
  }

  const existing = mapDepositTransactionRow(res.data);
  const matches =
    existing.depositId === submitted.depositId &&
    existing.transactionType === 'receipt' &&
    existing.transactionDate === submitted.transactionDate &&
    existing.amountPaise === submitted.amountPaise &&
    existing.paymentMethodCode === submitted.paymentMethodCode &&
    (existing.reference ?? null) === (submitted.reference ?? null) &&
    (existing.reason ?? null) === (submitted.reason ?? null);

  if (matches) {
    return { status: 'matched', transaction: existing };
  }

  return { status: 'mismatch', transaction: existing };
}

export type DepositTransactionReversalReconciliationResult =
  | { status: 'matched'; transaction: PersistedDepositTransaction }
  | {
      status: 'already_reversed_mismatch';
      transaction: PersistedDepositTransaction;
    }
  | { status: 'still_posted'; transaction: PersistedDepositTransaction }
  | { status: 'not_found' };

export async function reconcileDepositTransactionReversal(
  client: DepositDbClientLike,
  propertyId: string,
  transactionId: string,
  normalizedReason: string
): Promise<DepositTransactionReversalReconciliationResult> {
  const res = await client.getDepositTransactionById(propertyId, transactionId);
  if (res.error) {
    throw res.error;
  }
  if (!res.data) {
    return { status: 'not_found' };
  }

  const txn = mapDepositTransactionRow(res.data);
  if (txn.status === 'posted') {
    return { status: 'still_posted', transaction: txn };
  }

  if (txn.reversalReason === normalizedReason) {
    return { status: 'matched', transaction: txn };
  }

  return { status: 'already_reversed_mismatch', transaction: txn };
}

export type DepositSettlementReconciliationResult =
  | { status: 'matched'; deposit: PersistedSecurityDeposit }
  | { status: 'already_settled_mismatch'; deposit: PersistedSecurityDeposit }
  | { status: 'still_open'; deposit: PersistedSecurityDeposit }
  | { status: 'not_found' };

export async function reconcileDepositSettlement(
  client: DepositDbClientLike,
  propertyId: string,
  depositId: string,
  normalizedSettlementNotes: string | null
): Promise<DepositSettlementReconciliationResult> {
  const res = await client.getDepositById(propertyId, depositId);
  if (res.error) {
    throw res.error;
  }
  if (!res.data) {
    return { status: 'not_found' };
  }

  const deposit = mapSecurityDepositRow(res.data);
  if (deposit.status === 'open') {
    return { status: 'still_open', deposit };
  }

  if ((deposit.settlementNotes ?? null) === normalizedSettlementNotes) {
    return { status: 'matched', deposit };
  }

  return { status: 'already_settled_mismatch', deposit };
}
