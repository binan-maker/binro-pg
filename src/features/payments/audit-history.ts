import type {
  FinancialAuditEntityType,
  Json,
  SecurityDepositTransactionType,
} from '@/lib/supabase/types';
import {
  formatIndianDateTimeIst,
  formatIsoDateToIndian,
  formatPaiseInr,
} from '@/utils/format';

import { formatBillingPeriodRangeLabel } from './recording-helpers';
import type {
  FinancialAuditAction,
  FinancialAuditCursor,
  FinancialAuditEventCategory,
  FinancialAuditLogSummaryDbRow,
  PaymentMethodRecord,
  PaymentTenantSummaryDbRow,
  PersistedPaymentBillingPeriod,
  SanitizedAuditHistoryItem,
} from './types';
import { isValidUuid } from './validation';

export const FINANCIAL_AUDIT_ENTITY_TYPES: readonly FinancialAuditEntityType[] = [
  'payment',
  'payment_allocation',
  'security_deposit',
  'security_deposit_transaction',
  'billing_period',
] as const;

export const FINANCIAL_AUDIT_ACTIONS: readonly FinancialAuditAction[] = [
  'payment_recorded',
  'payment_reversed',
  'allocation_created',
  'allocation_reconciled',
  'allocation_reversed',
  'allocation_reconciliation_reversed',
  'deposit_created',
  'deposit_settled',
  'deposit_receipt_recorded',
  'deposit_deduction_recorded',
  'deposit_refund_recorded',
  'deposit_transaction_reversed',
  'billing_period_calculated',
  'billing_period_superseded',
] as const;

export const FINANCIAL_AUDIT_CATEGORIES: readonly FinancialAuditEventCategory[] = [
  'all',
  'payments',
  'allocations',
  'deposits',
  'billing',
] as const;

const STRICT_CURSOR_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const STRICT_ISO_CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REASON_SUMMARY_LENGTH = 240;

export function isValidAuditCategory(
  value: unknown
): value is FinancialAuditEventCategory {
  return (
    typeof value === 'string' &&
    (FINANCIAL_AUDIT_CATEGORIES as readonly string[]).includes(value)
  );
}

export function getEntityTypesForAuditCategory(
  category: FinancialAuditEventCategory
): readonly FinancialAuditEntityType[] {
  switch (category) {
    case 'payments':
      return ['payment'];
    case 'allocations':
      return ['payment_allocation'];
    case 'deposits':
      return ['security_deposit', 'security_deposit_transaction'];
    case 'billing':
      return ['billing_period'];
    case 'all':
    default:
      return FINANCIAL_AUDIT_ENTITY_TYPES;
  }
}

export function getAuditCategoryForEntityType(
  entityType: FinancialAuditEntityType
): Exclude<FinancialAuditEventCategory, 'all'> {
  switch (entityType) {
    case 'payment':
      return 'payments';
    case 'payment_allocation':
      return 'allocations';
    case 'security_deposit':
    case 'security_deposit_transaction':
      return 'deposits';
    case 'billing_period':
    default:
      return 'billing';
  }
}

/**
 * Validates keyset pagination cursor strictly before interpolating into PostgREST `.or(...)` filters.
 */
export function validateAuditCursor(
  cursor: unknown
): { ok: true; cursor: FinancialAuditCursor } | { ok: false; error: string } {
  if (typeof cursor !== 'object' || cursor === null || Array.isArray(cursor)) {
    return { ok: false, error: 'Audit pagination cursor must be an object.' };
  }

  const rawCreatedAt = Reflect.get(cursor, 'createdAt');
  const rawId = Reflect.get(cursor, 'id');

  if (typeof rawId !== 'string' || !isValidUuid(rawId)) {
    return { ok: false, error: 'Audit pagination cursor id must be a valid UUID.' };
  }

  if (typeof rawCreatedAt !== 'string') {
    return {
      ok: false,
      error: 'Audit pagination cursor timestamp must be a valid ISO timestamp.',
    };
  }

  const trimmedTs = rawCreatedAt.trim();
  if (
    rawCreatedAt !== trimmedTs ||
    trimmedTs.length === 0 ||
    trimmedTs.includes(',') ||
    trimmedTs.includes('(') ||
    trimmedTs.includes(')') ||
    trimmedTs.includes('"') ||
    trimmedTs.includes("'") ||
    trimmedTs.includes(' ') ||
    !STRICT_CURSOR_TIMESTAMP_REGEX.test(trimmedTs)
  ) {
    return {
      ok: false,
      error: 'Audit pagination cursor timestamp format is invalid.',
    };
  }

  const parsedMs = Date.parse(trimmedTs);
  if (!Number.isFinite(parsedMs)) {
    return {
      ok: false,
      error: 'Audit pagination cursor timestamp is out of range.',
    };
  }

  const datePart = trimmedTs.slice(0, 10);
  if (formatIsoDateToIndian(datePart) === '—') {
    return {
      ok: false,
      error: 'Audit pagination cursor calendar date is invalid.',
    };
  }

  return {
    ok: true,
    cursor: {
      createdAt: trimmedTs,
      id: rawId.trim().toLowerCase(),
    },
  };
}

export function parseAuditSnapshotObject(
  snapshot: Json | null | undefined
): Record<string, unknown> | null {
  if (typeof snapshot !== 'object' || snapshot === null || Array.isArray(snapshot)) {
    return null;
  }
  return snapshot as Record<string, unknown>;
}

function readOwnField(
  obj: Record<string, unknown> | null,
  key: string
): unknown {
  if (!obj || !Object.prototype.hasOwnProperty.call(obj, key)) {
    return undefined;
  }
  return obj[key];
}

function readNonNegativeSafeInt(value: unknown): number | null {
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value >= 0
  ) {
    return value;
  }
  return null;
}

function readValidIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!STRICT_ISO_CALENDAR_DATE_REGEX.test(trimmed)) {
    return null;
  }
  return formatIsoDateToIndian(trimmed) === '—' ? null : trimmed;
}

function readValidUuidField(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return isValidUuid(trimmed) ? trimmed : null;
}

function readSafeShortCode(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) {
    return null;
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function sanitizeAuditTextSummary(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length === 0) {
    return null;
  }

  if (cleaned.length <= MAX_REASON_SUMMARY_LENGTH) {
    return cleaned;
  }

  return `${cleaned.slice(0, MAX_REASON_SUMMARY_LENGTH - 1).trimEnd()}…`;
}

function readDepositTransactionType(
  value: unknown
): SecurityDepositTransactionType | null {
  if (value === 'receipt' || value === 'deduction' || value === 'refund') {
    return value;
  }
  return null;
}

function formatMethodFallbackLabel(code: string): string {
  const words = code
    .trim()
    .split('_')
    .filter((w) => w.length > 0)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.length > 0 ? words.join(' ') : 'Payment Method';
}

export interface AllowlistedAuditSnapshotContext {
  amountPaise: number | null;
  paymentMethodCode: string | null;
  billingPeriodId: string | null;
  periodStart: string | null;
  periodEndExclusive: string | null;
  depositTransactionType: SecurityDepositTransactionType | null;
  isReplacementPayment: boolean;
  reasonSummary: string | null;
}

/**
 * Extracts strictly allowlisted operational fields per entity_type from before_data/after_data.
 * Never copies raw snapshot objects or exposes correlation, xid, actor, or idempotency metadata.
 */
export function extractAllowlistedAuditContext(params: {
  entityType: FinancialAuditEntityType;
  action: string;
  rowReason: string | null;
  rowAmountPaise: number | null;
  rowBillingPeriodId: string | null;
  beforeData: Json | null | undefined;
  afterData: Json | null | undefined;
}): AllowlistedAuditSnapshotContext {
  const beforeObj = parseAuditSnapshotObject(params.beforeData);
  const afterObj = parseAuditSnapshotObject(params.afterData);

  const rowReasonSummary = sanitizeAuditTextSummary(params.rowReason);
  const rowAmount = readNonNegativeSafeInt(params.rowAmountPaise);
  const rowPeriodId = readValidUuidField(params.rowBillingPeriodId);

  if (params.entityType === 'payment') {
    const afterSupersedesId = readValidUuidField(
      readOwnField(afterObj, 'supersedes_payment_id')
    );
    const amountPaise =
      rowAmount ??
      readNonNegativeSafeInt(readOwnField(afterObj, 'amount_paise')) ??
      readNonNegativeSafeInt(readOwnField(beforeObj, 'amount_paise'));
    const paymentMethodCode =
      readSafeShortCode(readOwnField(afterObj, 'payment_method_code')) ??
      readSafeShortCode(readOwnField(beforeObj, 'payment_method_code'));
    const reversalReason =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'reversal_reason')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'reversal_reason'));
    const notes =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'notes')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'notes'));

    return {
      amountPaise,
      paymentMethodCode,
      billingPeriodId: null,
      periodStart: null,
      periodEndExclusive: null,
      depositTransactionType: null,
      isReplacementPayment: afterSupersedesId !== null,
      reasonSummary: rowReasonSummary ?? reversalReason ?? notes ?? null,
    };
  }

  if (params.entityType === 'payment_allocation') {
    const amountPaise =
      rowAmount ??
      readNonNegativeSafeInt(readOwnField(afterObj, 'amount_paise')) ??
      readNonNegativeSafeInt(readOwnField(beforeObj, 'amount_paise'));
    const billingPeriodId =
      readValidUuidField(readOwnField(afterObj, 'billing_period_id')) ??
      readValidUuidField(readOwnField(beforeObj, 'billing_period_id')) ??
      rowPeriodId;
    const reversalReason =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'reversal_reason')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'reversal_reason'));

    return {
      amountPaise,
      paymentMethodCode: null,
      billingPeriodId,
      periodStart: null,
      periodEndExclusive: null,
      depositTransactionType: null,
      isReplacementPayment: false,
      reasonSummary: rowReasonSummary ?? reversalReason ?? null,
    };
  }

  if (params.entityType === 'security_deposit') {
    const amountPaise =
      rowAmount ??
      readNonNegativeSafeInt(readOwnField(afterObj, 'expected_amount_paise')) ??
      readNonNegativeSafeInt(readOwnField(beforeObj, 'expected_amount_paise'));
    const settlementNotes =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'settlement_notes')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'settlement_notes'));
    const notes =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'notes')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'notes'));

    return {
      amountPaise,
      paymentMethodCode: null,
      billingPeriodId: null,
      periodStart: null,
      periodEndExclusive: null,
      depositTransactionType: null,
      isReplacementPayment: false,
      reasonSummary: rowReasonSummary ?? settlementNotes ?? notes ?? null,
    };
  }

  if (params.entityType === 'security_deposit_transaction') {
    const amountPaise =
      rowAmount ??
      readNonNegativeSafeInt(readOwnField(afterObj, 'amount_paise')) ??
      readNonNegativeSafeInt(readOwnField(beforeObj, 'amount_paise'));
    const paymentMethodCode =
      readSafeShortCode(readOwnField(afterObj, 'payment_method_code')) ??
      readSafeShortCode(readOwnField(beforeObj, 'payment_method_code'));
    const inferredType: SecurityDepositTransactionType | null =
      params.action === 'deposit_receipt_recorded'
        ? 'receipt'
        : params.action === 'deposit_deduction_recorded'
          ? 'deduction'
          : params.action === 'deposit_refund_recorded'
            ? 'refund'
            : null;
    const depositTransactionType =
      readDepositTransactionType(readOwnField(afterObj, 'transaction_type')) ??
      readDepositTransactionType(readOwnField(beforeObj, 'transaction_type')) ??
      inferredType;
    const reversalReason =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'reversal_reason')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'reversal_reason'));
    const reason =
      sanitizeAuditTextSummary(readOwnField(afterObj, 'reason')) ??
      sanitizeAuditTextSummary(readOwnField(beforeObj, 'reason'));

    return {
      amountPaise,
      paymentMethodCode,
      billingPeriodId: null,
      periodStart: null,
      periodEndExclusive: null,
      depositTransactionType,
      isReplacementPayment: false,
      reasonSummary: rowReasonSummary ?? reversalReason ?? reason ?? null,
    };
  }

  // billing_period
  const amountPaise =
    rowAmount ??
    readNonNegativeSafeInt(readOwnField(afterObj, 'calculated_amount_paise')) ??
    readNonNegativeSafeInt(readOwnField(beforeObj, 'calculated_amount_paise'));
  const periodStart =
    readValidIsoDate(readOwnField(afterObj, 'period_start')) ??
    readValidIsoDate(readOwnField(beforeObj, 'period_start'));
  const periodEndExclusive =
    readValidIsoDate(readOwnField(afterObj, 'period_end_exclusive')) ??
    readValidIsoDate(readOwnField(beforeObj, 'period_end_exclusive'));

  return {
    amountPaise,
    paymentMethodCode: null,
    billingPeriodId: rowPeriodId,
    periodStart,
    periodEndExclusive,
    depositTransactionType: null,
    isReplacementPayment: false,
    reasonSummary: rowReasonSummary,
  };
}

function buildSafePeriodRangeLabel(
  periodStart: string | null,
  periodEndExclusive: string | null
): string | null {
  if (!periodStart || !periodEndExclusive) {
    return null;
  }
  const formatted = formatBillingPeriodRangeLabel(
    periodStart,
    periodEndExclusive
  );
  return formatted.includes('—') ? null : formatted;
}

function presentAuditActionCopy(params: {
  action: string;
  entityType: FinancialAuditEntityType;
  amountPaise: number | null;
  methodLabel: string | null;
  periodRangeLabel: string | null;
  depositTransactionType: SecurityDepositTransactionType | null;
  isReplacementPayment: boolean;
}): { title: string; description: string } {
  const amountLabel =
    params.amountPaise !== null ? formatPaiseInr(params.amountPaise) : null;
  const methodSuffix = params.methodLabel ? ` via ${params.methodLabel}` : '';
  const periodSuffix = params.periodRangeLabel
    ? ` for ${params.periodRangeLabel}`
    : '';

  switch (params.action) {
    case 'payment_recorded': {
      if (params.isReplacementPayment) {
        return {
          title: 'Replacement Payment Recorded',
          description: amountLabel
            ? `Recorded replacement rent payment of ${amountLabel}${methodSuffix}`
            : `Recorded replacement rent payment${methodSuffix}`,
        };
      }
      return {
        title: 'Rent Payment Recorded',
        description: amountLabel
          ? `Recorded rent payment of ${amountLabel}${methodSuffix}`
          : `Recorded rent payment${methodSuffix}`,
      };
    }

    case 'payment_reversed': {
      if (params.isReplacementPayment) {
        return {
          title: 'Replacement Payment Reversed',
          description: amountLabel
            ? `Reversed replacement rent payment of ${amountLabel}${methodSuffix}`
            : `Reversed replacement rent payment${methodSuffix}`,
        };
      }
      return {
        title: 'Rent Payment Reversed',
        description: amountLabel
          ? `Reversed rent payment of ${amountLabel}${methodSuffix}`
          : `Reversed rent payment${methodSuffix}`,
      };
    }

    case 'allocation_created':
      return {
        title: 'Payment Allocated',
        description: amountLabel
          ? `Allocated ${amountLabel} to billing period${periodSuffix}`
          : `Allocated payment to billing period${periodSuffix}`,
      };

    case 'allocation_reconciled':
      return {
        title: 'Allocation Reconciled',
        description: amountLabel
          ? `Reconciled ${amountLabel} allocation to billing period${periodSuffix}`
          : `Reconciled payment allocation${periodSuffix}`,
      };

    case 'allocation_reversed':
      return {
        title: 'Allocation Reversed',
        description: amountLabel
          ? `Reversed ${amountLabel} allocation${periodSuffix}`
          : `Reversed payment allocation${periodSuffix}`,
      };

    case 'allocation_reconciliation_reversed':
      return {
        title: 'Reconciled Allocation Reversed',
        description: amountLabel
          ? `Reversed ${amountLabel} reconciled allocation${periodSuffix}`
          : `Reversed reconciled payment allocation${periodSuffix}`,
      };

    case 'deposit_created':
      return {
        title: 'Security Deposit Created',
        description: amountLabel
          ? `Created security deposit expectation of ${amountLabel}`
          : 'Created security deposit record',
      };

    case 'deposit_settled':
      return {
        title: 'Security Deposit Settled',
        description: amountLabel
          ? `Settled security deposit (${amountLabel} expected)`
          : 'Settled security deposit',
      };

    case 'deposit_receipt_recorded':
      return {
        title: 'Security Deposit Received',
        description: amountLabel
          ? `Recorded security deposit receipt of ${amountLabel}${methodSuffix}`
          : `Recorded security deposit receipt${methodSuffix}`,
      };

    case 'deposit_deduction_recorded':
      return {
        title: 'Security Deposit Deduction Recorded',
        description: amountLabel
          ? `Recorded security deposit deduction of ${amountLabel}`
          : 'Recorded security deposit deduction',
      };

    case 'deposit_refund_recorded':
      return {
        title: 'Security Deposit Refund Recorded',
        description: amountLabel
          ? `Recorded security deposit refund of ${amountLabel}${methodSuffix}`
          : `Recorded security deposit refund${methodSuffix}`,
      };

    case 'deposit_transaction_reversed': {
      const typeWord =
        params.depositTransactionType === 'receipt'
          ? 'receipt'
          : params.depositTransactionType === 'deduction'
            ? 'deduction'
            : params.depositTransactionType === 'refund'
              ? 'refund'
              : 'transaction';
      const titleWord =
        params.depositTransactionType === 'receipt'
          ? 'Receipt'
          : params.depositTransactionType === 'deduction'
            ? 'Deduction'
            : params.depositTransactionType === 'refund'
              ? 'Refund'
              : 'Transaction';
      return {
        title: `Security Deposit ${titleWord} Reversed`,
        description: amountLabel
          ? `Reversed security deposit ${typeWord} of ${amountLabel}`
          : `Reversed security deposit ${typeWord}`,
      };
    }

    case 'billing_period_calculated':
      return {
        title: 'Billing Period Calculated',
        description: amountLabel
          ? `Calculated rent of ${amountLabel}${periodSuffix}`
          : `Calculated billing period${periodSuffix}`,
      };

    case 'billing_period_superseded':
      return {
        title: 'Billing Period Superseded',
        description: amountLabel
          ? `Superseded billing period${periodSuffix} (${amountLabel})`
          : `Superseded billing period${periodSuffix}`,
      };

    default: {
      const categoryLabel =
        params.entityType === 'payment'
          ? 'Payment'
          : params.entityType === 'payment_allocation'
            ? 'Payment Allocation'
            : params.entityType === 'security_deposit' ||
                params.entityType === 'security_deposit_transaction'
              ? 'Security Deposit'
              : 'Billing Period';
      return {
        title: `${categoryLabel} Event`,
        description: amountLabel
          ? `Recorded ${categoryLabel.toLowerCase()} update of ${amountLabel}`
          : `Recorded ${categoryLabel.toLowerCase()} update`,
      };
    }
  }
}

export interface AuditEnrichmentContext {
  methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  tenantsById?: ReadonlyMap<string, PaymentTenantSummaryDbRow>;
  periodsById?: ReadonlyMap<string, PersistedPaymentBillingPeriod>;
}

/**
 * Converts a financial audit query row into a strictly sanitized presentation item.
 * Constructs a brand-new object using only allowlisted fields — never spreads raw DB rows.
 */
export function sanitizeFinancialAuditLogRow(
  row: FinancialAuditLogSummaryDbRow,
  enrichment: AuditEnrichmentContext = {}
): SanitizedAuditHistoryItem {
  const extracted = extractAllowlistedAuditContext({
    entityType: row.entity_type,
    action: row.action,
    rowReason: row.reason,
    rowAmountPaise: row.amount_paise,
    rowBillingPeriodId: row.billing_period_id,
    beforeData: row.before_data,
    afterData: row.after_data,
  });

  const methodLabel = extracted.paymentMethodCode
    ? (enrichment.methodsByCode?.get(extracted.paymentMethodCode)?.label ??
      formatMethodFallbackLabel(extracted.paymentMethodCode))
    : null;

  const periodFromLookup =
    (extracted.billingPeriodId
      ? enrichment.periodsById?.get(extracted.billingPeriodId)
      : undefined) ??
    (row.entity_type === 'billing_period'
      ? enrichment.periodsById?.get(row.entity_id)
      : undefined);

  const periodRangeLabel =
    buildSafePeriodRangeLabel(
      extracted.periodStart,
      extracted.periodEndExclusive
    ) ??
    (periodFromLookup
      ? buildSafePeriodRangeLabel(
          periodFromLookup.periodStart,
          periodFromLookup.periodEndExclusive
        )
      : null);

  const tenantRow = row.tenant_id
    ? enrichment.tenantsById?.get(row.tenant_id)
    : undefined;
  const tenantName =
    sanitizeAuditTextSummary(tenantRow?.full_name) ?? 'Resident';

  const copy = presentAuditActionCopy({
    action: row.action,
    entityType: row.entity_type,
    amountPaise: extracted.amountPaise,
    methodLabel,
    periodRangeLabel,
    depositTransactionType: extracted.depositTransactionType,
    isReplacementPayment: extracted.isReplacementPayment,
  });

  const safeAction =
    readSafeShortCode(row.action) ?? 'financial_event';

  return {
    id: row.id,
    category: getAuditCategoryForEntityType(row.entity_type),
    entityType: row.entity_type,
    action: safeAction,
    title: copy.title,
    description: copy.description,
    reasonSummary: extracted.reasonSummary,
    actorLabel: 'Owner',
    amountPaise: extracted.amountPaise,
    createdAt: row.created_at,
    timestampIstLabel: formatIndianDateTimeIst(row.created_at),
    tenantName,
    methodLabel,
    periodRangeLabel,
    depositTransactionType: extracted.depositTransactionType,
    isReplacementPayment: extracted.isReplacementPayment,
  };
}

export function sanitizeFinancialAuditLogRows(
  rows: readonly FinancialAuditLogSummaryDbRow[],
  enrichment: AuditEnrichmentContext = {}
): SanitizedAuditHistoryItem[] {
  return rows.map((row) => sanitizeFinancialAuditLogRow(row, enrichment));
}
