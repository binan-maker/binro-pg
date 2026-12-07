import {
  addPaiseSafe,
  computePaymentAllocationSummary,
  computePeriodAllocationSummary,
  parseRupeesToPaise,
} from '@/features/financial';
import { compareIsoDates, isValidIsoDate } from '@/features/rent/dates';
import { getTodayIndianIsoDate } from '@/features/stays/dates';

import type {
  AllocatePaymentToPeriodInput,
  NormalizedPaymentAllocationItem,
  PaymentAllocationRequestInput,
  PaymentMethodRecord,
  PaymentStayContextDbRow,
  PersistedPayment,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
  RecordRentPaymentInput,
  RecordReplacementPaymentInput,
  ReversePaymentAllocationInput,
  ReverseRentPaymentInput,
} from './types';

export const PAYMENT_REFERENCE_MAX_LENGTH = 120;
export const PAYMENT_NOTES_MAX_LENGTH = 1000;
export const REVERSAL_REASON_MAX_LENGTH = 500;
export const PAYMENT_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PaymentValidationOutcome<T, Field extends string = string> =
  | { isValid: true; value: T; fieldErrors: Partial<Record<Field, string>> }
  | {
      isValid: false;
      fieldErrors: Partial<Record<Field, string>>;
      summaryError: string;
    };

export function isValidUuid(value: string): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function normalizeOptionalPaymentText(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeAllocationListForComparison(
  items: readonly NormalizedPaymentAllocationItem[] | null | undefined
): NormalizedPaymentAllocationItem[] {
  if (!items || items.length === 0) {
    return [];
  }
  return [...items]
    .map((item) => ({
      billing_period_id: item.billing_period_id.trim().toLowerCase(),
      amount_paise: item.amount_paise,
    }))
    .sort((a, b) => a.billing_period_id.localeCompare(b.billing_period_id));
}

export function createCanonicalPaymentPayloadSignature(params: {
  stayId: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  allocations: readonly NormalizedPaymentAllocationItem[] | null;
}): string {
  return JSON.stringify([
    params.stayId.trim().toLowerCase(),
    params.paymentDate.trim(),
    params.amountPaise,
    params.paymentMethodCode.trim(),
    params.reference,
    params.notes,
    normalizeAllocationListForComparison(params.allocations),
  ]);
}

export function createCanonicalReplacementPayloadSignature(params: {
  supersedesPaymentId: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  allocations: readonly NormalizedPaymentAllocationItem[] | null;
}): string {
  return JSON.stringify([
    'replacement_v1',
    params.supersedesPaymentId.trim().toLowerCase(),
    params.paymentDate.trim(),
    params.amountPaise,
    params.paymentMethodCode.trim(),
    params.reference,
    params.notes,
    normalizeAllocationListForComparison(params.allocations),
  ]);
}

let idempotencyFallbackCounter = 0;

export function generatePaymentIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `pay_${cryptoObj.randomUUID().replace(/-/g, '')}`;
  }

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `pay_${hex}`;
  }

  idempotencyFallbackCounter += 1;
  return `pay_${Date.now().toString(36)}_${idempotencyFallbackCounter.toString(36)}`;
}

export function validatePaymentIsoDate(
  rawDate: string,
  todayIst?: string
): { ok: true; date: string } | { ok: false; error: string } {
  const trimmed = typeof rawDate === 'string' ? rawDate.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: 'Payment date is required in YYYY-MM-DD format.',
    };
  }

  if (!isValidIsoDate(trimmed)) {
    return {
      ok: false,
      error: 'Payment date must be a valid calendar date (YYYY-MM-DD).',
    };
  }

  const today = todayIst ?? getTodayIndianIsoDate();
  if (compareIsoDates(trimmed, today) > 0) {
    return {
      ok: false,
      error: 'Payment date cannot be a future date (IST).',
    };
  }

  return { ok: true, date: trimmed };
}

export function validateReversalReasonText(
  rawReason: string
): { ok: true; reason: string } | { ok: false; error: string } {
  const trimmed = typeof rawReason === 'string' ? rawReason.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'Reversal reason is required.' };
  }
  if (trimmed.length > REVERSAL_REASON_MAX_LENGTH) {
    return {
      ok: false,
      error: `Reversal reason must be ${REVERSAL_REASON_MAX_LENGTH} characters or less.`,
    };
  }
  return { ok: true, reason: trimmed };
}

function validateInlineAllocations(params: {
  rawAllocations: readonly PaymentAllocationRequestInput[] | undefined;
  paymentAmountPaise: number | null;
  stayId: string;
  propertyId: string;
  periodsById?: ReadonlyMap<string, PersistedPaymentBillingPeriod>;
  existingPeriodAllocations?: readonly PersistedPaymentAllocation[];
}):
  | { ok: true; allocations: NormalizedPaymentAllocationItem[] | null }
  | { ok: false; error: string } {
  const raw = params.rawAllocations;
  if (!raw || raw.length === 0) {
    return { ok: true, allocations: null };
  }

  const seenPeriods = new Set<string>();
  const normalized: NormalizedPaymentAllocationItem[] = [];
  const amounts: number[] = [];

  for (const item of raw) {
    if (!item || !isValidUuid(item.billingPeriodId)) {
      return {
        ok: false,
        error: 'Each selected billing period must have a valid identifier.',
      };
    }

    const periodId = item.billingPeriodId.trim();
    const periodKey = periodId.toLowerCase();
    if (seenPeriods.has(periodKey)) {
      return {
        ok: false,
        error: 'Each billing period can only appear once in a payment allocation.',
      };
    }
    seenPeriods.add(periodKey);

    let resolvedPaise: number | null = null;
    if (typeof item.amountPaise === 'number') {
      if (!Number.isSafeInteger(item.amountPaise) || item.amountPaise <= 0) {
        return {
          ok: false,
          error: 'Each allocation amount must be a positive whole rupee/paise value.',
        };
      }
      resolvedPaise = item.amountPaise;
    } else if (typeof item.rupeesInput === 'string') {
      const parsed = parseRupeesToPaise(item.rupeesInput, {
        allowZero: false,
        fieldLabel: 'Allocation amount',
      });
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      resolvedPaise = parsed.paise;
    } else {
      return {
        ok: false,
        error: 'Allocation amount is required for each selected billing period.',
      };
    }

    if (params.periodsById) {
      const period = params.periodsById.get(periodId);
      if (!period) {
        return {
          ok: false,
          error:
            'One of the selected billing periods could not be verified for this stay.',
        };
      }
      if (
        period.propertyId !== params.propertyId ||
        period.stayId !== params.stayId
      ) {
        return {
          ok: false,
          error: 'Selected billing period must belong to the same resident stay.',
        };
      }
      if (period.status !== 'calculated') {
        return {
          ok: false,
          error:
            'Superseded billing periods cannot receive rent payment allocations.',
        };
      }

      if (params.existingPeriodAllocations) {
        const summary = computePeriodAllocationSummary(
          period,
          params.existingPeriodAllocations
        );
        const remaining = summary.remainingDuePaise ?? 0;
        if (resolvedPaise > remaining) {
          return {
            ok: false,
            error:
              'Allocation exceeds the remaining outstanding balance on a selected billing period.',
          };
        }
      }
    }

    amounts.push(resolvedPaise);
    normalized.push({
      billing_period_id: periodId,
      amount_paise: resolvedPaise,
    });
  }

  let totalAllocated = 0;
  try {
    totalAllocated = addPaiseSafe(amounts);
  } catch {
    return {
      ok: false,
      error: 'Total allocation amount exceeds the supported numeric range.',
    };
  }

  if (
    params.paymentAmountPaise !== null &&
    totalAllocated > params.paymentAmountPaise
  ) {
    return {
      ok: false,
      error: 'Total allocation amount cannot exceed the payment amount.',
    };
  }

  normalized.sort((a, b) =>
    a.billing_period_id.localeCompare(b.billing_period_id)
  );
  return { ok: true, allocations: normalized };
}

export function validateRecordRentPaymentInput(
  input: RecordRentPaymentInput,
  context: {
    propertyId: string;
    stay: PaymentStayContextDbRow | null;
    methodsByCode: ReadonlyMap<string, PaymentMethodRecord>;
    periodsById?: ReadonlyMap<string, PersistedPaymentBillingPeriod>;
    existingPeriodAllocations?: readonly PersistedPaymentAllocation[];
    todayIst?: string;
  }
): PaymentValidationOutcome<
  {
    stayId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: NormalizedPaymentAllocationItem[] | null;
  },
  | 'stayId'
  | 'paymentDate'
  | 'amountRupeesInput'
  | 'paymentMethodCode'
  | 'reference'
  | 'notes'
  | 'allocations'
> {
  const fieldErrors: Partial<
    Record<
      | 'stayId'
      | 'paymentDate'
      | 'amountRupeesInput'
      | 'paymentMethodCode'
      | 'reference'
      | 'notes'
      | 'allocations',
      string
    >
  > = {};

  if (!isValidUuid(input.stayId)) {
    fieldErrors.stayId = 'A valid resident stay is required.';
  } else if (
    !context.stay ||
    context.stay.property_id !== context.propertyId ||
    context.stay.id !== input.stayId.trim()
  ) {
    fieldErrors.stayId = 'Target stay could not be verified in the active property.';
  }

  const dateRes = validatePaymentIsoDate(input.paymentDate, context.todayIst);
  if (!dateRes.ok) {
    fieldErrors.paymentDate = dateRes.error;
  }

  const amountRes = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Payment amount',
  });
  if (!amountRes.ok) {
    fieldErrors.amountRupeesInput = amountRes.error;
  }

  const methodCode =
    typeof input.paymentMethodCode === 'string'
      ? input.paymentMethodCode.trim()
      : '';
  const selectedMethod = methodCode
    ? context.methodsByCode.get(methodCode) ?? null
    : null;

  if (!methodCode) {
    fieldErrors.paymentMethodCode = 'Select a payment method.';
  } else if (!selectedMethod) {
    fieldErrors.paymentMethodCode = 'Selected payment method is not recognized.';
  } else if (!selectedMethod.isActive) {
    fieldErrors.paymentMethodCode =
      'Selected payment method is inactive and cannot be used for new payments.';
  }

  const normalizedRef = normalizeOptionalPaymentText(input.reference);
  if (
    normalizedRef !== null &&
    normalizedRef.length > PAYMENT_REFERENCE_MAX_LENGTH
  ) {
    fieldErrors.reference = `Reference must be ${PAYMENT_REFERENCE_MAX_LENGTH} characters or less.`;
  } else if (selectedMethod?.requiresReference && normalizedRef === null) {
    fieldErrors.reference = `${selectedMethod.label} requires a reference or transaction ID.`;
  }

  const normalizedNotes = normalizeOptionalPaymentText(input.notes);
  if (normalizedNotes !== null && normalizedNotes.length > PAYMENT_NOTES_MAX_LENGTH) {
    fieldErrors.notes = `Notes must be ${PAYMENT_NOTES_MAX_LENGTH} characters or less.`;
  }

  const allocRes = validateInlineAllocations({
    rawAllocations: input.allocations,
    paymentAmountPaise: amountRes.ok ? amountRes.paise : null,
    stayId: input.stayId.trim(),
    propertyId: context.propertyId,
    periodsById: context.periodsById,
    existingPeriodAllocations: context.existingPeriodAllocations,
  });
  if (!allocRes.ok) {
    fieldErrors.allocations = allocRes.error;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !dateRes.ok || !amountRes.ok || !allocRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please verify the payment fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      stayId: input.stayId.trim(),
      paymentDate: dateRes.date,
      amountPaise: amountRes.paise,
      paymentMethodCode: methodCode,
      reference: normalizedRef,
      notes: normalizedNotes,
      allocations: allocRes.allocations,
    },
  };
}

export function validateAllocatePaymentInput(
  input: AllocatePaymentToPeriodInput,
  context: {
    propertyId: string;
    payment: PersistedPayment | null;
    period: PersistedPaymentBillingPeriod | null;
    existingAllocations: readonly PersistedPaymentAllocation[];
  }
): PaymentValidationOutcome<
  {
    paymentId: string;
    billingPeriodId: string;
    amountPaise: number;
  },
  'paymentId' | 'billingPeriodId' | 'amountRupeesInput'
> {
  const fieldErrors: Partial<
    Record<'paymentId' | 'billingPeriodId' | 'amountRupeesInput', string>
  > = {};

  if (!isValidUuid(input.paymentId) || !context.payment) {
    fieldErrors.paymentId = 'Target payment could not be verified.';
  } else if (context.payment.propertyId !== context.propertyId) {
    fieldErrors.paymentId = 'Target payment belongs to a different property.';
  } else if (context.payment.status !== 'posted') {
    fieldErrors.paymentId = 'Funds cannot be allocated from a reversed payment.';
  }

  if (!isValidUuid(input.billingPeriodId) || !context.period) {
    fieldErrors.billingPeriodId = 'Target billing period could not be verified.';
  } else if (context.period.status !== 'calculated') {
    fieldErrors.billingPeriodId =
      'Superseded billing periods cannot receive payment allocations.';
  } else if (
    context.payment &&
    (context.period.propertyId !== context.payment.propertyId ||
      context.period.stayId !== context.payment.stayId ||
      context.period.tenantId !== context.payment.tenantId)
  ) {
    fieldErrors.billingPeriodId =
      'Billing period must belong to the same resident stay as the payment.';
  }

  if (context.payment && context.period && !fieldErrors.paymentId && !fieldErrors.billingPeriodId) {
    const duplicateActivePair = context.existingAllocations.some(
      (a) =>
        a.status === 'active' &&
        a.paymentId === context.payment?.id &&
        a.billingPeriodId === context.period?.id
    );
    if (duplicateActivePair) {
      fieldErrors.billingPeriodId =
        'This payment already has an active allocation to that billing period.';
    }
  }

  const amountRes = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Allocation amount',
  });
  if (!amountRes.ok) {
    fieldErrors.amountRupeesInput = amountRes.error;
  } else if (context.payment && context.period) {
    const paySummary = computePaymentAllocationSummary(
      context.payment,
      context.existingAllocations
    );
    const periodSummary = computePeriodAllocationSummary(
      context.period,
      context.existingAllocations
    );
    const remainingDue = periodSummary.remainingDuePaise ?? 0;

    if (amountRes.paise > paySummary.unallocatedPaise) {
      fieldErrors.amountRupeesInput =
        'Allocation amount exceeds the payment unallocated balance.';
    } else if (amountRes.paise > remainingDue) {
      fieldErrors.amountRupeesInput =
        'Allocation amount exceeds the billing period remaining balance.';
    }
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !amountRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please verify the allocation fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      paymentId: input.paymentId.trim(),
      billingPeriodId: input.billingPeriodId.trim(),
      amountPaise: amountRes.paise,
    },
  };
}

export function validateReverseAllocationInput(
  input: ReversePaymentAllocationInput,
  allocation: PersistedPaymentAllocation | null,
  propertyId: string
): PaymentValidationOutcome<
  {
    allocationId: string;
    reversalReason: string;
  },
  'allocationId' | 'reversalReason'
> {
  const fieldErrors: Partial<Record<'allocationId' | 'reversalReason', string>> =
    {};

  if (
    !isValidUuid(input.allocationId) ||
    !allocation ||
    allocation.propertyId !== propertyId
  ) {
    fieldErrors.allocationId = 'Payment allocation could not be verified.';
  } else if (allocation.status !== 'active') {
    fieldErrors.allocationId = 'This payment allocation is already reversed.';
  }

  const reasonRes = validateReversalReasonText(input.reversalReason);
  if (!reasonRes.ok) {
    fieldErrors.reversalReason = reasonRes.error;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !reasonRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the allocation reversal fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      allocationId: input.allocationId.trim(),
      reversalReason: reasonRes.reason,
    },
  };
}

export function validateReversePaymentInput(
  input: ReverseRentPaymentInput,
  context: {
    propertyId: string;
    payment: PersistedPayment | null;
    allocations: readonly PersistedPaymentAllocation[];
  }
): PaymentValidationOutcome<
  {
    paymentId: string;
    reversalReason: string;
    activeAllocationIds: string[];
  },
  'paymentId' | 'reversalReason'
> {
  const fieldErrors: Partial<Record<'paymentId' | 'reversalReason', string>> =
    {};

  const activeAllocationIds = context.payment
    ? context.allocations
        .filter(
          (a) =>
            a.paymentId === context.payment?.id &&
            a.propertyId === context.propertyId &&
            a.status === 'active'
        )
        .map((a) => a.id)
    : [];

  if (
    !isValidUuid(input.paymentId) ||
    !context.payment ||
    context.payment.propertyId !== context.propertyId
  ) {
    fieldErrors.paymentId = 'Payment record could not be verified.';
  } else if (context.payment.status !== 'posted') {
    fieldErrors.paymentId = 'This rent payment has already been reversed.';
  } else if (
    activeAllocationIds.length > 0 &&
    input.reverseActiveAllocationsFirst !== true
  ) {
    fieldErrors.paymentId =
      'Reverse all active billing period allocations before reversing this payment.';
  }

  const reasonRes = validateReversalReasonText(input.reversalReason);
  if (!reasonRes.ok) {
    fieldErrors.reversalReason = reasonRes.error;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !reasonRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the payment reversal fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      paymentId: input.paymentId.trim(),
      reversalReason: reasonRes.reason,
      activeAllocationIds,
    },
  };
}

export function validateReplacementPaymentInput(
  input: RecordReplacementPaymentInput,
  context: {
    propertyId: string;
    supersededPayment: PersistedPayment | null;
    supersededAllocations: readonly PersistedPaymentAllocation[];
    supersedingPaymentExists: boolean;
    methodsByCode: ReadonlyMap<string, PaymentMethodRecord>;
    periodsById?: ReadonlyMap<string, PersistedPaymentBillingPeriod>;
    existingPeriodAllocations?: readonly PersistedPaymentAllocation[];
    todayIst?: string;
  }
): PaymentValidationOutcome<
  {
    supersedesPaymentId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: NormalizedPaymentAllocationItem[] | null;
  },
  | 'supersedesPaymentId'
  | 'paymentDate'
  | 'amountRupeesInput'
  | 'paymentMethodCode'
  | 'reference'
  | 'notes'
  | 'allocations'
> {
  const fieldErrors: Partial<
    Record<
      | 'supersedesPaymentId'
      | 'paymentDate'
      | 'amountRupeesInput'
      | 'paymentMethodCode'
      | 'reference'
      | 'notes'
      | 'allocations',
      string
    >
  > = {};

  if (
    !isValidUuid(input.supersedesPaymentId) ||
    !context.supersededPayment ||
    context.supersededPayment.propertyId !== context.propertyId
  ) {
    fieldErrors.supersedesPaymentId = 'Original payment could not be verified.';
  } else if (context.supersededPayment.status !== 'reversed') {
    fieldErrors.supersedesPaymentId =
      'Only an already reversed payment can be superseded by a replacement payment.';
  } else if (context.supersedingPaymentExists) {
    fieldErrors.supersedesPaymentId =
      'This reversed payment has already been superseded by a replacement payment.';
  } else if (
    context.supersededAllocations.some(
      (a) =>
        a.paymentId === context.supersededPayment?.id && a.status === 'active'
    )
  ) {
    fieldErrors.supersedesPaymentId =
      'Reversed payment still has active allocations; reverse them before recording a replacement payment.';
  }

  const dateRes = validatePaymentIsoDate(input.paymentDate, context.todayIst);
  if (!dateRes.ok) {
    fieldErrors.paymentDate = dateRes.error;
  }

  const amountRes = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Replacement payment amount',
  });
  if (!amountRes.ok) {
    fieldErrors.amountRupeesInput = amountRes.error;
  }

  const methodCode =
    typeof input.paymentMethodCode === 'string'
      ? input.paymentMethodCode.trim()
      : '';
  const selectedMethod = methodCode
    ? context.methodsByCode.get(methodCode) ?? null
    : null;

  if (!methodCode) {
    fieldErrors.paymentMethodCode = 'Select a payment method.';
  } else if (!selectedMethod) {
    fieldErrors.paymentMethodCode = 'Selected payment method is not recognized.';
  } else if (!selectedMethod.isActive) {
    fieldErrors.paymentMethodCode =
      'Selected payment method is inactive and cannot be used for new payments.';
  }

  const normalizedRef = normalizeOptionalPaymentText(input.reference);
  if (
    normalizedRef !== null &&
    normalizedRef.length > PAYMENT_REFERENCE_MAX_LENGTH
  ) {
    fieldErrors.reference = `Reference must be ${PAYMENT_REFERENCE_MAX_LENGTH} characters or less.`;
  } else if (selectedMethod?.requiresReference && normalizedRef === null) {
    fieldErrors.reference = `${selectedMethod.label} requires a reference or transaction ID.`;
  }

  const normalizedNotes = normalizeOptionalPaymentText(input.notes);
  if (normalizedNotes !== null && normalizedNotes.length > PAYMENT_NOTES_MAX_LENGTH) {
    fieldErrors.notes = `Notes must be ${PAYMENT_NOTES_MAX_LENGTH} characters or less.`;
  }

  if (context.supersededPayment) {
    const allocRes = validateInlineAllocations({
      rawAllocations: input.allocations,
      paymentAmountPaise: amountRes.ok ? amountRes.paise : null,
      stayId: context.supersededPayment.stayId,
      propertyId: context.propertyId,
      periodsById: context.periodsById,
      existingPeriodAllocations: context.existingPeriodAllocations,
    });
    if (!allocRes.ok) {
      fieldErrors.allocations = allocRes.error;
    }

    const firstError = Object.values(fieldErrors).find(Boolean);
    if (firstError || !dateRes.ok || !amountRes.ok || !allocRes.ok) {
      return {
        isValid: false,
        fieldErrors,
        summaryError:
          firstError ?? 'Please verify the replacement payment fields.',
      };
    }

    return {
      isValid: true,
      fieldErrors: {},
      value: {
        supersedesPaymentId: input.supersedesPaymentId.trim(),
        paymentDate: dateRes.date,
        amountPaise: amountRes.paise,
        paymentMethodCode: methodCode,
        reference: normalizedRef,
        notes: normalizedNotes,
        allocations: allocRes.allocations,
      },
    };
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  return {
    isValid: false,
    fieldErrors,
    summaryError: firstError ?? 'Please verify the replacement payment fields.',
  };
}
