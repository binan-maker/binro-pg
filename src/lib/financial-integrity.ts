import {
  getFinancialRecordAmountPaise,
  getFinancialRecordOriginalAmountPaise,
  paiseToRupeesExact,
  rupeesToPaiseExact,
} from '@/lib/financial-ledger';
import { applyTenancyCheckout } from '@/lib/tenant-foundation';
import {
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type DepositPaymentMode,
  type MockFinancialRecord,
  type MockTenant,
} from '@/types/home';
import type {
  DepositDueAllocationInput,
  MovedOutTenantRecord,
  TenancyHistoryEntry,
} from '@/types/tenants';
import { determineDuePeriod, getTodayDateString, isValidDateString } from '@/utils/finance';

export type TenantLookupResult =
  | { tenant: MockTenant; source: 'active' }
  | { tenant: MovedOutTenantRecord; source: 'moved_out' };

export type IntegrityCheckResult =
  | { ok: true }
  | { ok: false; message: string };

/**
 * Resolves a tenant by permanent tenant ID across active tenants first,
 * falling back to moved-out / archived tenants without losing identity.
 */
export function findTenantAcrossActiveAndMovedOut(
  tenantId: string | undefined,
  activeTenants: readonly MockTenant[],
  movedOutTenants: readonly MovedOutTenantRecord[]
): TenantLookupResult | null {
  if (!tenantId) return null;
  const active = activeTenants.find((item) => item.id === tenantId);
  if (active) {
    return { tenant: active, source: 'active' };
  }
  const movedOut = movedOutTenants.find((item) => item.id === tenantId);
  if (movedOut) {
    return { tenant: movedOut, source: 'moved_out' };
  }
  return null;
}

/**
 * Enforces owner-level isolation for financial mutations outside demo mode.
 * Legacy records without `ownerId` inside the active owner's isolated workspace remain editable.
 * Records stamped with a different `ownerId` are always rejected.
 */
export function checkFinancialRecordOwnerAccess(params: {
  record: Pick<MockFinancialRecord, 'ownerId'>;
  currentOwnerId: string | undefined;
  isDemoMode: boolean;
}): IntegrityCheckResult {
  if (params.isDemoMode) {
    return { ok: true };
  }
  const recordOwnerId = params.record.ownerId?.trim();
  if (!recordOwnerId) {
    return { ok: true };
  }
  const currentOwnerId = params.currentOwnerId?.trim();
  if (!currentOwnerId) {
    return {
      ok: false,
      message: 'Authentication is required to modify this owner financial record.',
    };
  }
  if (recordOwnerId !== currentOwnerId) {
    return {
      ok: false,
      message: 'Cannot modify a financial record belonging to another owner workspace.',
    };
  }
  return { ok: true };
}

export type SecurityDepositTotalsPaise = {
  receivedPaise: number;
  adjustedPaise: number;
  refundedPaise: number;
  heldPaise: number;
};

/**
 * Computes security deposit received/adjusted/refunded totals in integer paise.
 * Works for active tenants, moved-out tenants, and orphaned legacy records where
 * the tenant object is no longer present so balance guards are never bypassed.
 */
export function computeSecurityDepositTotalsForGuard(params: {
  tenant: Pick<MockTenant, 'id' | 'propertyId' | 'previousPropertyIds'> | null;
  tenantId: string;
  financialRecords: readonly MockFinancialRecord[];
}): SecurityDepositTotalsPaise {
  const { tenant, tenantId, financialRecords } = params;
  const allowedPropertyIds = tenant
    ? new Set<string>(
        [tenant.propertyId, ...(tenant.previousPropertyIds ?? [])].filter(Boolean)
      )
    : null;

  let receivedPaise = 0;
  let adjustedPaise = 0;
  let refundedPaise = 0;

  for (const record of financialRecords) {
    if (record.tenantId !== tenantId) continue;
    if (allowedPropertyIds && !allowedPropertyIds.has(record.propertyId)) continue;

    const amountPaise = getFinancialRecordAmountPaise(record);
    if (amountPaise <= 0) continue;

    if (record.type === 'collection' && record.category === 'Security Deposit') {
      receivedPaise += amountPaise;
    } else if (record.type === 'deposit_adjustment') {
      adjustedPaise += amountPaise;
    } else if (record.type === 'deposit_refund') {
      refundedPaise += amountPaise;
    }
  }

  return {
    receivedPaise,
    adjustedPaise,
    refundedPaise,
    heldPaise: Math.max(0, receivedPaise - adjustedPaise - refundedPaise),
  };
}

/**
 * Protects security deposit integrity when editing a Security Deposit collection,
 * including after tenant checkout or archival.
 */
export function validateSecurityDepositCollectionEdit(params: {
  existing: MockFinancialRecord;
  nextAmountPaise: number;
  tenant: Pick<MockTenant, 'id' | 'propertyId' | 'previousPropertyIds'> | null;
  financialRecords: readonly MockFinancialRecord[];
}): IntegrityCheckResult {
  const { existing, nextAmountPaise, tenant, financialRecords } = params;
  if (existing.category !== 'Security Deposit' || !existing.tenantId) {
    return { ok: true };
  }
  const oldAmountPaise = getFinancialRecordAmountPaise(existing);
  const totals = computeSecurityDepositTotalsForGuard({
    tenant,
    tenantId: existing.tenantId,
    financialRecords,
  });
  const nextReceivedPaise = totals.receivedPaise - oldAmountPaise + nextAmountPaise;
  if (nextReceivedPaise < totals.adjustedPaise + totals.refundedPaise) {
    return {
      ok: false,
      message:
        'Cannot reduce this deposit below what has already been adjusted or refunded.',
    };
  }
  return { ok: true };
}

/**
 * Protects security deposit integrity when deleting a Security Deposit collection,
 * including after tenant checkout or archival.
 */
export function validateSecurityDepositCollectionDelete(params: {
  existing: MockFinancialRecord;
  tenant: Pick<MockTenant, 'id' | 'propertyId' | 'previousPropertyIds'> | null;
  financialRecords: readonly MockFinancialRecord[];
}): IntegrityCheckResult {
  const { existing, tenant, financialRecords } = params;
  if (existing.category !== 'Security Deposit' || !existing.tenantId) {
    return { ok: true };
  }
  const amountPaise = getFinancialRecordAmountPaise(existing);
  const totals = computeSecurityDepositTotalsForGuard({
    tenant,
    tenantId: existing.tenantId,
    financialRecords,
  });
  const nextReceivedPaise = totals.receivedPaise - amountPaise;
  if (nextReceivedPaise < totals.adjustedPaise + totals.refundedPaise) {
    return {
      ok: false,
      message:
        'Cannot delete this deposit receipt because part of it has already been adjusted or refunded.',
    };
  }
  return { ok: true };
}

export type TenantDeletionPlan = {
  archived: boolean;
  nextTenants: MockTenant[];
  nextMovedOutTenants: MovedOutTenantRecord[];
  nextFinancialRecords: MockFinancialRecord[];
  nextTenancyHistory: TenancyHistoryEntry[];
  keepAvatar: boolean;
};

/**
 * Plans safe tenant deletion without losing historical financial records or orphaning
 * tenant references. Reuses `movedOutTenants` + `tenancyHistory`:
 * - If the tenant has ANY financial records, archives the tenant record into
 *   `movedOutTenants` (preserving `id`, `ownerId`, and `previousPropertyIds`), closes
 *   open tenancy history, and preserves ALL financial records verbatim.
 * - If the tenant has NO financial records, removes the active tenant record cleanly
 *   and closes any open tenancy history entry.
 */
export function planTenantDeletion(params: {
  tenant: MockTenant;
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  tenancyHistory: readonly TenancyHistoryEntry[];
  checkoutDate?: string;
}): TenantDeletionPlan {
  const {
    tenant,
    activeTenants,
    movedOutTenants,
    financialRecords,
    tenancyHistory,
    checkoutDate,
  } = params;

  const hasFinancialHistory = financialRecords.some(
    (record) => record.tenantId === tenant.id
  );
  const nextTenants = activeTenants.filter((item) => item.id !== tenant.id);
  const nextTenancyHistory = applyTenancyCheckout({
    history: tenancyHistory,
    tenant,
    checkoutDate,
  });

  if (hasFinancialHistory) {
    const archivedRecord: MovedOutTenantRecord = {
      ...tenant,
      id: tenant.id,
      ownerId: tenant.ownerId,
      status: 'moved_out',
    };
    const nextMovedOutTenants = [
      archivedRecord,
      ...movedOutTenants.filter((item) => item.id !== tenant.id),
    ];
    return {
      archived: true,
      nextTenants,
      nextMovedOutTenants,
      nextFinancialRecords: [...financialRecords],
      nextTenancyHistory,
      keepAvatar: true,
    };
  }

  return {
    archived: false,
    nextTenants,
    nextMovedOutTenants: [...movedOutTenants],
    nextFinancialRecords: [...financialRecords],
    nextTenancyHistory,
    keepAvatar: false,
  };
}

export type CollectionDeletionPlanResult =
  | {
      ok: true;
      nextFinancialRecords: MockFinancialRecord[];
      recreatedDue: boolean;
      restoredExistingDue: boolean;
    }
  | { ok: false; message: string };

/**
 * Plans collection deletion with full integrity checks:
 * 1. Verifies owner access outside demo mode.
 * 2. Protects security deposit balances across active, moved-out, and orphaned records.
 * 3. Restores an existing linked due using exact integer paise math.
 * 4. Only recreates a missing linked due when the tenant still exists in active or
 *    moved-out tenants — never recreates dues for deleted/nonexistent tenants.
 * 5. Preserves original `propertyId` and `ownerId` on any restored/recreated due.
 */
export function planCollectionDeletion(params: {
  collection: MockFinancialRecord;
  financialRecords: readonly MockFinancialRecord[];
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  currentOwnerId: string | undefined;
  isDemoMode: boolean;
  todayISO?: string;
}): CollectionDeletionPlanResult {
  const {
    collection,
    financialRecords,
    activeTenants,
    movedOutTenants,
    currentOwnerId,
    isDemoMode,
    todayISO,
  } = params;

  const ownerCheck = checkFinancialRecordOwnerAccess({
    record: collection,
    currentOwnerId,
    isDemoMode,
  });
  if (!ownerCheck.ok) {
    return ownerCheck;
  }

  const tenantLookup = findTenantAcrossActiveAndMovedOut(
    collection.tenantId,
    activeTenants,
    movedOutTenants
  );

  const depositCheck = validateSecurityDepositCollectionDelete({
    existing: collection,
    tenant: tenantLookup?.tenant ?? null,
    financialRecords,
  });
  if (!depositCheck.ok) {
    return depositCheck;
  }

  const amountPaise = getFinancialRecordAmountPaise(collection);
  let nextRecords = financialRecords.filter((record) => record.id !== collection.id);
  let restoredExistingDue = false;
  let recreatedDue = false;

  if (collection.relatedDueId) {
    const linkedDueIndex = nextRecords.findIndex(
      (record) => record.id === collection.relatedDueId && record.type === 'due'
    );

    if (linkedDueIndex >= 0) {
      const linkedDue = nextRecords[linkedDueIndex];
      const restoredPaise = getFinancialRecordAmountPaise(linkedDue) + amountPaise;
      const originalPaise = Math.max(
        restoredPaise,
        getFinancialRecordOriginalAmountPaise(linkedDue)
      );
      const restoredDue: MockFinancialRecord = {
        ...linkedDue,
        amount: paiseToRupeesExact(restoredPaise),
        amountPaise: restoredPaise,
        paymentStatus: restoredPaise >= originalPaise ? 'due' : 'partial',
      };
      nextRecords = nextRecords.map((record, idx) =>
        idx === linkedDueIndex ? restoredDue : record
      );
      restoredExistingDue = true;
    } else if (tenantLookup) {
      const dueOwnerId =
        collection.ownerId ?? tenantLookup.tenant.ownerId ?? currentOwnerId;
      const fallbackDate =
        collection.dueFrom || collection.dueTo || todayISO || getTodayDateString();
      const restoredDue: MockFinancialRecord = {
        id: collection.relatedDueId,
        ...(dueOwnerId ? { ownerId: dueOwnerId } : {}),
        propertyId: collection.propertyId,
        tenantId: collection.tenantId,
        type: 'due',
        period: determineDuePeriod(fallbackDate),
        amount: paiseToRupeesExact(amountPaise),
        amountPaise,
        originalAmount: paiseToRupeesExact(amountPaise),
        originalAmountPaise: amountPaise,
        category: collection.relatedDueCategory ?? collection.category ?? 'Rent',
        dueFrom: collection.dueFrom,
        dueTo: collection.dueTo,
        description: `${collection.relatedDueCategory ?? collection.category ?? 'Rent'} due`,
        paymentStatus: 'due',
      };
      nextRecords = [restoredDue, ...nextRecords];
      recreatedDue = true;
    }
  }

  return {
    ok: true,
    nextFinancialRecords: nextRecords,
    recreatedDue,
    restoredExistingDue,
  };
}

export type DepositAdjustmentPlanResult =
  | {
      ok: true;
      nextFinancialRecords: MockFinancialRecord[];
      createdRecords: MockFinancialRecord[];
      remainingHeld: number;
      remainingHeldPaise: number;
    }
  | { ok: false; message: string };

/**
 * Plans a security deposit adjustment against existing pending dues for an active,
 * checked-out, or archived tenant.
 * - Never reactivates the tenancy or creates new rent dues.
 * - Preserves original deposit receipts and all existing financial history.
 * - Enforces owner isolation and exact integer paise math.
 * - Attributes each adjustment to the adjusted due's `propertyId` so transferred
 *   property dues remain accurately attributed.
 */
export function planDepositAdjustmentForDues(params: {
  tenantId: string;
  allocations: readonly DepositDueAllocationInput[];
  reason?: string;
  recordedBy?: string;
  date?: string;
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  currentOwnerId: string | undefined;
  isDemoMode: boolean;
  todayISO?: string;
  createAdjustmentId: () => string;
  formatReceiptNumber: (
    record: Pick<MockFinancialRecord, 'id' | 'type' | 'receiptNumber'>
  ) => string;
  formatPeriodRange: (dueFrom?: string, dueTo?: string) => string;
}): DepositAdjustmentPlanResult {
  const {
    tenantId,
    allocations: rawAllocations,
    reason,
    recordedBy,
    date,
    activeTenants,
    movedOutTenants,
    financialRecords,
    currentOwnerId,
    isDemoMode,
    todayISO,
    createAdjustmentId,
    formatReceiptNumber,
    formatPeriodRange,
  } = params;

  const tenantLookup = findTenantAcrossActiveAndMovedOut(
    tenantId,
    activeTenants,
    movedOutTenants
  );
  if (!tenantLookup) {
    return { ok: false, message: 'Tenant not found.' };
  }
  const { tenant } = tenantLookup;

  const tenantOwnerCheck = checkFinancialRecordOwnerAccess({
    record: tenant,
    currentOwnerId,
    isDemoMode,
  });
  if (!tenantOwnerCheck.ok) {
    return tenantOwnerCheck;
  }

  const allocations = rawAllocations.filter(
    (item) => item.dueId && Number.isFinite(item.amount)
  );
  if (allocations.length === 0) {
    return { ok: false, message: 'Select at least one pending due to adjust.' };
  }

  const seenDueIds = new Set<string>();
  for (const item of allocations) {
    if (seenDueIds.has(item.dueId)) {
      return { ok: false, message: 'Duplicate due selected for adjustment.' };
    }
    seenDueIds.add(item.dueId);
  }

  const allowedPropertyIds = new Set<string>(
    [tenant.propertyId, ...(tenant.previousPropertyIds ?? [])].filter(Boolean)
  );
  const depositTotals = computeSecurityDepositTotalsForGuard({
    tenant,
    tenantId: tenant.id,
    financialRecords,
  });
  const availablePaise = depositTotals.heldPaise;
  if (availablePaise <= 0) {
    return { ok: false, message: 'No available security deposit balance to adjust.' };
  }

  const txDate =
    date && isValidDateString(date)
      ? date
      : todayISO && isValidDateString(todayISO)
        ? todayISO
        : getTodayDateString();
  const trimmedReason = reason?.trim() ?? '';
  const trimmedRecordedBy = recordedBy?.trim() || undefined;

  type ResolvedAllocation = {
    due: MockFinancialRecord;
    allocationPaise: number;
    remainingDuePaise: number;
  };
  const resolved: ResolvedAllocation[] = [];
  let totalAllocationPaise = 0;

  for (const item of allocations) {
    const allocationPaise = rupeesToPaiseExact(item.amount);
    if (!Number.isSafeInteger(allocationPaise) || allocationPaise <= 0) {
      return { ok: false, message: 'Enter a valid adjustment amount greater than ₹0.' };
    }
    const due = financialRecords.find(
      (record) =>
        record.id === item.dueId &&
        record.type === 'due' &&
        record.tenantId === tenant.id &&
        allowedPropertyIds.has(record.propertyId)
    );
    if (!due) {
      return { ok: false, message: 'One of the selected dues could not be found.' };
    }
    const dueOwnerCheck = checkFinancialRecordOwnerAccess({
      record: due,
      currentOwnerId,
      isDemoMode,
    });
    if (!dueOwnerCheck.ok) {
      return dueOwnerCheck;
    }
    const dueOutstandingPaise = getFinancialRecordAmountPaise(due);
    if (dueOutstandingPaise <= 0) {
      return { ok: false, message: 'Selected due has already been settled.' };
    }
    if (allocationPaise > dueOutstandingPaise) {
      return {
        ok: false,
        message: `Adjustment cannot exceed the outstanding balance for ${due.category ?? 'the selected due'}.`,
      };
    }
    totalAllocationPaise += allocationPaise;
    resolved.push({
      due,
      allocationPaise,
      remainingDuePaise: dueOutstandingPaise - allocationPaise,
    });
  }

  if (totalAllocationPaise > availablePaise) {
    return {
      ok: false,
      message: 'Total adjustment cannot exceed the available security deposit balance.',
    };
  }

  const dueUpdates = new Map<string, MockFinancialRecord>();
  const createdRecords: MockFinancialRecord[] = [];
  const existingIds = new Set(financialRecords.map((record) => record.id));
  const period = determineDuePeriod(txDate);
  const createdAt = new Date().toISOString();

  for (const item of resolved) {
    const nextDueAmount = paiseToRupeesExact(item.remainingDuePaise);
    const originalDuePaise = getFinancialRecordOriginalAmountPaise(item.due);
    dueUpdates.set(item.due.id, {
      ...item.due,
      amount: nextDueAmount,
      amountPaise: item.remainingDuePaise,
      originalAmount: item.due.originalAmount ?? paiseToRupeesExact(originalDuePaise),
      originalAmountPaise: item.due.originalAmountPaise ?? originalDuePaise,
      paymentStatus: item.remainingDuePaise === 0 ? 'paid' : 'partial',
    });

    const adjId = createAdjustmentId();
    if (existingIds.has(adjId)) {
      return { ok: false, message: 'Duplicate adjustment ID detected. Please try again.' };
    }
    existingIds.add(adjId);

    const category = item.due.category ?? 'Rent';
    const periodLabel = formatPeriodRange(item.due.dueFrom, item.due.dueTo);
    const relatedDueLabel =
      item.due.dueFrom || item.due.dueTo ? `${category} ${periodLabel}` : category;
    const adjOwnerId = item.due.ownerId ?? tenant.ownerId ?? currentOwnerId;

    createdRecords.push({
      id: adjId,
      ...(adjOwnerId ? { ownerId: adjOwnerId } : {}),
      propertyId: item.due.propertyId,
      tenantId: tenant.id,
      type: 'deposit_adjustment',
      period,
      amount: paiseToRupeesExact(item.allocationPaise),
      amountPaise: item.allocationPaise,
      category,
      dueFrom: item.due.dueFrom,
      dueTo: item.due.dueTo,
      recordedAt: txDate,
      createdAt,
      receiptNumber: formatReceiptNumber({ id: adjId, type: 'deposit_adjustment' }),
      recordedBy: trimmedRecordedBy,
      relatedDueId: item.due.id,
      relatedDueLabel,
      relatedDueCategory: category,
      remainingDueAfter: nextDueAmount,
      remainingDueAfterPaise: item.remainingDuePaise,
      description: trimmedReason || `Adjusted against ${category}`,
    });
  }

  const remainingHeldPaise = Math.max(0, availablePaise - totalAllocationPaise);
  const nextFinancialRecords: MockFinancialRecord[] = [
    ...createdRecords,
    ...financialRecords.map((record) => dueUpdates.get(record.id) ?? record),
  ];

  return {
    ok: true,
    nextFinancialRecords,
    createdRecords,
    remainingHeld: paiseToRupeesExact(remainingHeldPaise),
    remainingHeldPaise,
  };
}

export type DepositRefundPlanResult =
  | {
      ok: true;
      nextFinancialRecords: MockFinancialRecord[];
      refundRecord: MockFinancialRecord;
      remainingHeld: number;
      remainingHeldPaise: number;
      refundId: string;
    }
  | { ok: false; message: string };

/**
 * Plans a security deposit refund for an active, checked-out, or archived tenant.
 * - Never reactivates the tenancy or creates new rent dues.
 * - Preserves all existing deposit receipts, adjustments, and prior refunds.
 * - Prevents refunds exceeding the remaining refundable balance and rejects
 *   duplicate refund IDs or refunds when the refundable balance is zero.
 * - Enforces owner isolation and exact integer paise math.
 */
export function planDepositRefund(params: {
  tenantId: string;
  amount: number;
  refundDate: string;
  paymentMode: DepositPaymentMode;
  note?: string;
  recordedBy?: string;
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  currentOwnerId: string | undefined;
  isDemoMode: boolean;
  createRefundId: () => string;
  formatReceiptNumber: (
    record: Pick<MockFinancialRecord, 'id' | 'type' | 'receiptNumber'>
  ) => string;
}): DepositRefundPlanResult {
  const {
    tenantId,
    amount,
    refundDate,
    paymentMode,
    note,
    recordedBy,
    activeTenants,
    movedOutTenants,
    financialRecords,
    currentOwnerId,
    isDemoMode,
    createRefundId,
    formatReceiptNumber,
  } = params;

  const tenantLookup = findTenantAcrossActiveAndMovedOut(
    tenantId,
    activeTenants,
    movedOutTenants
  );
  if (!tenantLookup) {
    return { ok: false, message: 'Tenant not found.' };
  }
  const { tenant } = tenantLookup;

  const tenantOwnerCheck = checkFinancialRecordOwnerAccess({
    record: tenant,
    currentOwnerId,
    isDemoMode,
  });
  if (!tenantOwnerCheck.ok) {
    return tenantOwnerCheck;
  }

  const amountPaise = rupeesToPaiseExact(amount);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    return { ok: false, message: 'Enter a valid refund amount greater than ₹0.' };
  }

  if (!isValidDateString(refundDate)) {
    return { ok: false, message: 'Select a valid refund date.' };
  }

  if (!DEPOSIT_PAYMENT_MODE_OPTIONS.includes(paymentMode)) {
    return { ok: false, message: 'Select a valid payment mode.' };
  }

  const depositTotals = computeSecurityDepositTotalsForGuard({
    tenant,
    tenantId: tenant.id,
    financialRecords,
  });
  if (depositTotals.heldPaise <= 0) {
    return {
      ok: false,
      message: 'No available security deposit balance to refund.',
    };
  }
  if (amountPaise > depositTotals.heldPaise) {
    return {
      ok: false,
      message: 'Refund amount cannot exceed the available security deposit balance.',
    };
  }

  const refundId = createRefundId();
  if (financialRecords.some((record) => record.id === refundId)) {
    return { ok: false, message: 'Duplicate refund ID detected. Please try again.' };
  }

  const refundOwnerId = tenant.ownerId ?? currentOwnerId;
  const refundRecord: MockFinancialRecord = {
    id: refundId,
    ...(refundOwnerId ? { ownerId: refundOwnerId } : {}),
    propertyId: tenant.propertyId,
    tenantId: tenant.id,
    type: 'deposit_refund',
    period: determineDuePeriod(refundDate),
    amount: paiseToRupeesExact(amountPaise),
    amountPaise,
    category: 'Security Deposit',
    dueTo: refundDate,
    recordedAt: refundDate,
    createdAt: new Date().toISOString(),
    receiptNumber: formatReceiptNumber({ id: refundId, type: 'deposit_refund' }),
    paymentMode,
    recordedBy: recordedBy?.trim() || undefined,
    description: note?.trim() || 'Deposit refunded to tenant',
  };

  const remainingHeldPaise = Math.max(0, depositTotals.heldPaise - amountPaise);
  return {
    ok: true,
    nextFinancialRecords: [refundRecord, ...financialRecords],
    refundRecord,
    remainingHeld: paiseToRupeesExact(remainingHeldPaise),
    remainingHeldPaise,
    refundId,
  };
}

