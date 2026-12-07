import type { Href } from 'expo-router';

import type { AccessStatus, PropertyRole } from '@/features/access/types';
import { formatPaiseInr } from '@/features/financial';
import type { SemanticTone } from '@/types/common';
import { buildPaymentDetailRoute } from '@/types/navigation';

import { FINANCIAL_AUDIT_CATEGORIES } from './audit-history';
import type {
  FinancialAuditEventCategory,
  SanitizedAuditHistoryItem,
} from './types';
import { isValidUuid } from './validation';

export const AUDIT_CATEGORY_FILTER_LABELS: Record<
  FinancialAuditEventCategory,
  string
> = {
  all: 'All Activity',
  payments: 'Payments',
  allocations: 'Allocations',
  deposits: 'Security Deposits',
  billing: 'Billing Periods',
};

export interface AuditCategoryFilterOption {
  value: FinancialAuditEventCategory;
  label: string;
}

export const AUDIT_CATEGORY_FILTER_OPTIONS: readonly AuditCategoryFilterOption[] =
  FINANCIAL_AUDIT_CATEGORIES.map((category) => ({
    value: category,
    label: AUDIT_CATEGORY_FILTER_LABELS[category],
  }));

export function getAuditCategoryLabel(
  category: Exclude<FinancialAuditEventCategory, 'all'>
): string {
  return AUDIT_CATEGORY_FILTER_LABELS[category];
}

export function getAuditEventBadgeTone(
  item: Pick<
    SanitizedAuditHistoryItem,
    'category' | 'action' | 'isReplacementPayment'
  >
): SemanticTone {
  if (
    item.action === 'payment_reversed' ||
    item.action === 'allocation_reversed' ||
    item.action === 'allocation_reconciliation_reversed' ||
    item.action === 'deposit_transaction_reversed'
  ) {
    return 'warning';
  }
  if (item.action === 'billing_period_superseded') {
    return 'neutral';
  }
  if (item.isReplacementPayment) {
    return 'info';
  }
  if (
    item.action === 'payment_recorded' ||
    item.action === 'allocation_created' ||
    item.action === 'allocation_reconciled' ||
    item.action === 'deposit_receipt_recorded' ||
    item.action === 'deposit_settled' ||
    item.action === 'billing_period_calculated'
  ) {
    return 'success';
  }
  return 'info';
}

export interface AuditAccessCheckInput {
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  accessStatus: AccessStatus;
  activeProperty: { role: PropertyRole; status: string } | null;
  canViewAuditReports: boolean;
}

/**
 * Strict owner-only + active-property guard matching Stage 11C-D-D-B controller enforcement.
 */
export function canAccessAuditHistoryScreen(
  input: AuditAccessCheckInput
): boolean {
  return (
    !input.isAuthLoading &&
    input.isAuthenticated &&
    input.accessStatus === 'owner' &&
    input.canViewAuditReports &&
    input.activeProperty !== null &&
    input.activeProperty.role === 'owner' &&
    input.activeProperty.status === 'active'
  );
}

export type SanitizedAuditItemWithOptionalPaymentRef =
  SanitizedAuditHistoryItem & {
    paymentId?: string | null;
  };

/**
 * Resolves payment detail navigation ONLY when the sanitized item explicitly
 * carries a valid supported payment reference. Never invents IDs from `item.id`
 * and never navigates for unsupported entity types.
 */
export function resolveAuditPaymentDetailRoute(
  item: SanitizedAuditItemWithOptionalPaymentRef
): Href | null {
  if (
    item.entityType !== 'payment' &&
    item.entityType !== 'payment_allocation'
  ) {
    return null;
  }

  const candidatePaymentId =
    typeof item.paymentId === 'string' ? item.paymentId.trim() : '';
  if (!candidatePaymentId || !isValidUuid(candidatePaymentId)) {
    return null;
  }

  return buildPaymentDetailRoute(candidatePaymentId);
}

export interface AuditCardContextField {
  label: string;
  value: string;
}

export interface AuditCardDisplayModel {
  id: string;
  title: string;
  categoryLabel: string;
  badgeTone: SemanticTone;
  isReplacementPayment: boolean;
  description: string;
  amountLabel: string | null;
  timestampIstLabel: string;
  actorLabel: string;
  contextFields: AuditCardContextField[];
  paymentDetailRoute: Href | null;
}

export function buildAuditCardDisplayModel(
  item: SanitizedAuditItemWithOptionalPaymentRef
): AuditCardDisplayModel {
  const amountLabel =
    typeof item.amountPaise === 'number' &&
    Number.isSafeInteger(item.amountPaise) &&
    item.amountPaise >= 0
      ? formatPaiseInr(item.amountPaise)
      : null;

  const contextFields: AuditCardContextField[] = [];
  if (item.tenantName.trim().length > 0) {
    contextFields.push({ label: 'Resident', value: item.tenantName.trim() });
  }
  if (item.methodLabel && item.methodLabel.trim().length > 0) {
    contextFields.push({ label: 'Method', value: item.methodLabel.trim() });
  }
  if (item.periodRangeLabel && item.periodRangeLabel.trim().length > 0) {
    contextFields.push({
      label: 'Period',
      value: item.periodRangeLabel.trim(),
    });
  }
  if (item.reasonSummary && item.reasonSummary.trim().length > 0) {
    contextFields.push({ label: 'Details', value: item.reasonSummary.trim() });
  }

  return {
    id: item.id,
    title: item.title,
    categoryLabel: getAuditCategoryLabel(item.category),
    badgeTone: getAuditEventBadgeTone(item),
    isReplacementPayment: item.isReplacementPayment,
    description: item.description,
    amountLabel,
    timestampIstLabel:
      item.timestampIstLabel.trim().length > 0 ? item.timestampIstLabel : '—',
    actorLabel: item.actorLabel,
    contextFields,
    paymentDetailRoute: resolveAuditPaymentDetailRoute(item),
  };
}
