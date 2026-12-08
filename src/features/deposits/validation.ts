import { parseRupeesToPaise } from '@/features/financial/paise';
import type { PaymentMethodRecord } from '@/features/payments/types';
import {
  isValidUuid,
  validateReversalReasonText,
} from '@/features/payments/validation';
import { isValidIsoDate } from '@/features/rent/dates';

import type {
  CreateSecurityDepositInput,
  NormalizedCreateSecurityDepositInput,
  NormalizedRecordDepositDeductionInput,
  NormalizedRecordDepositReceiptInput,
  NormalizedRecordDepositRefundInput,
  RecordDepositDeductionInput,
  RecordDepositReceiptInput,
  RecordDepositRefundInput,
  ReverseDepositTransactionInput,
  SecurityDepositStatus,
  SecurityDepositTransactionStatus,
  SecurityDepositTransactionType,
  SettleSecurityDepositInput,
} from './types';

export const DEPOSIT_NOTES_MAX_LENGTH = 1000;
export const DEPOSIT_SETTLEMENT_NOTES_MAX_LENGTH = 1000;
export const DEPOSIT_REASON_MAX_LENGTH = 500;
export const DEPOSIT_REFERENCE_MAX_LENGTH = 120;
export const DEPOSIT_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

export function generateDepositReceiptIdempotencyKey(): string {
  const cryptoApi =
    typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;

  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `deprec_${cryptoApi.randomUUID()}`;
  }

  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
      ''
    );
    return `deprec_${hex}`;
  }

  return `deprec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

export function normalizeOptionalDepositNotes(
  value: string | null | undefined,
  maxLength: number = DEPOSIT_NOTES_MAX_LENGTH,
  fieldLabel: string = 'Notes'
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return { ok: true, value: null };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldLabel} cannot exceed ${maxLength} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeDepositReference(
  value: string | null | undefined
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return { ok: true, value: null };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > DEPOSIT_REFERENCE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Reference or transaction ID cannot exceed ${DEPOSIT_REFERENCE_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeDepositReason(
  value: string | null | undefined,
  required: boolean,
  fieldLabel: string = 'Reason'
): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0) {
    if (required) {
      return {
        ok: false,
        error: `${fieldLabel} is required.`,
      };
    }
    return { ok: true, value: null };
  }
  if (trimmed.length > DEPOSIT_REASON_MAX_LENGTH) {
    return {
      ok: false,
      error: `${fieldLabel} cannot exceed ${DEPOSIT_REASON_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateCreateDepositInput(
  input: CreateSecurityDepositInput
):
  | { ok: true; value: NormalizedCreateSecurityDepositInput }
  | { ok: false; error: string } {
  const stayId = typeof input.stayId === 'string' ? input.stayId.trim() : '';
  if (!isValidUuid(stayId)) {
    return { ok: false, error: 'Select an active resident stay first.' };
  }

  let expectedAmountPaise: number | null = null;
  const rawExpected =
    typeof input.expectedAmountRupeesInput === 'string'
      ? input.expectedAmountRupeesInput.trim()
      : '';
  if (rawExpected.length > 0) {
    const parsedExpected = parseRupeesToPaise(rawExpected, {
      allowZero: true,
      fieldLabel: 'Expected deposit amount',
    });
    if (!parsedExpected.ok) {
      return { ok: false, error: parsedExpected.error };
    }
    expectedAmountPaise = parsedExpected.paise;
  }

  const parsedNotes = normalizeOptionalDepositNotes(
    input.notes,
    DEPOSIT_NOTES_MAX_LENGTH,
    'Deposit notes'
  );
  if (!parsedNotes.ok) {
    return { ok: false, error: parsedNotes.error };
  }

  return {
    ok: true,
    value: {
      stayId,
      expectedAmountPaise,
      notes: parsedNotes.value,
    },
  };
}

export function validateRecordDepositReceiptInput(
  input: RecordDepositReceiptInput,
  options: {
    methods: readonly PaymentMethodRecord[];
    depositStatus?: SecurityDepositStatus;
  }
):
  | { ok: true; value: NormalizedRecordDepositReceiptInput }
  | { ok: false; error: string } {
  const depositId =
    typeof input.depositId === 'string' ? input.depositId.trim() : '';
  if (!isValidUuid(depositId)) {
    return { ok: false, error: 'Invalid security deposit selected.' };
  }

  if (options.depositStatus && options.depositStatus !== 'open') {
    return {
      ok: false,
      error: 'Cannot record a receipt on a settled security deposit.',
    };
  }

  const transactionDate =
    typeof input.transactionDate === 'string'
      ? input.transactionDate.trim()
      : '';
  if (!isValidIsoDate(transactionDate)) {
    return {
      ok: false,
      error: 'Enter a valid transaction date in YYYY-MM-DD format.',
    };
  }

  const parsedAmount = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Receipt amount',
  });
  if (!parsedAmount.ok) {
    return { ok: false, error: parsedAmount.error };
  }

  const methodCode =
    typeof input.paymentMethodCode === 'string'
      ? input.paymentMethodCode.trim()
      : '';
  if (!methodCode) {
    return { ok: false, error: 'Select a payment method.' };
  }

  const selectedMethod = options.methods.find((m) => m.code === methodCode);
  if (!selectedMethod) {
    return {
      ok: false,
      error: 'Selected payment method is not recognized. Refresh and retry.',
    };
  }
  if (!selectedMethod.isActive) {
    return {
      ok: false,
      error: `${selectedMethod.label} is inactive. Choose an active payment method.`,
    };
  }

  const parsedRef = normalizeDepositReference(input.reference);
  if (!parsedRef.ok) {
    return { ok: false, error: parsedRef.error };
  }
  if (selectedMethod.requiresReference && !parsedRef.value) {
    return {
      ok: false,
      error: `${selectedMethod.label} requires a reference or transaction ID.`,
    };
  }

  const parsedReason = normalizeDepositReason(input.reason, false, 'Notes');
  if (!parsedReason.ok) {
    return { ok: false, error: parsedReason.error };
  }

  const rawIdemKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim()
      : generateDepositReceiptIdempotencyKey();
  if (rawIdemKey.length > DEPOSIT_IDEMPOTENCY_KEY_MAX_LENGTH) {
    return { ok: false, error: 'Idempotency key exceeded maximum length.' };
  }

  return {
    ok: true,
    value: {
      depositId,
      transactionDate,
      amountPaise: parsedAmount.paise,
      paymentMethodCode: selectedMethod.code,
      reference: parsedRef.value,
      reason: parsedReason.value,
      idempotencyKey: rawIdemKey,
    },
  };
}

export function validateRecordDepositDeductionInput(
  input: RecordDepositDeductionInput,
  options?: {
    depositStatus?: SecurityDepositStatus;
    heldBalancePaise?: number;
  }
):
  | { ok: true; value: NormalizedRecordDepositDeductionInput }
  | { ok: false; error: string } {
  const depositId =
    typeof input.depositId === 'string' ? input.depositId.trim() : '';
  if (!isValidUuid(depositId)) {
    return { ok: false, error: 'Invalid security deposit selected.' };
  }

  if (options?.depositStatus && options.depositStatus !== 'open') {
    return {
      ok: false,
      error: 'Cannot record a deduction on a settled security deposit.',
    };
  }

  const transactionDate =
    typeof input.transactionDate === 'string'
      ? input.transactionDate.trim()
      : '';
  if (!isValidIsoDate(transactionDate)) {
    return {
      ok: false,
      error: 'Enter a valid deduction date in YYYY-MM-DD format.',
    };
  }

  const parsedAmount = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Deduction amount',
  });
  if (!parsedAmount.ok) {
    return { ok: false, error: parsedAmount.error };
  }

  if (
    typeof options?.heldBalancePaise === 'number' &&
    parsedAmount.paise > options.heldBalancePaise
  ) {
    return {
      ok: false,
      error: 'Deduction amount cannot exceed the current held balance.',
    };
  }

  const parsedReason = normalizeDepositReason(
    input.reason,
    true,
    'Deduction reason'
  );
  if (!parsedReason.ok || !parsedReason.value) {
    return {
      ok: false,
      error: parsedReason.ok
        ? 'Deduction reason is required.'
        : parsedReason.error,
    };
  }

  return {
    ok: true,
    value: {
      depositId,
      transactionDate,
      amountPaise: parsedAmount.paise,
      reason: parsedReason.value,
    },
  };
}

export function validateRecordDepositRefundInput(
  input: RecordDepositRefundInput,
  options: {
    methods: readonly PaymentMethodRecord[];
    depositStatus?: SecurityDepositStatus;
    heldBalancePaise?: number;
  }
):
  | { ok: true; value: NormalizedRecordDepositRefundInput }
  | { ok: false; error: string } {
  const depositId =
    typeof input.depositId === 'string' ? input.depositId.trim() : '';
  if (!isValidUuid(depositId)) {
    return { ok: false, error: 'Invalid security deposit selected.' };
  }

  if (options.depositStatus && options.depositStatus !== 'open') {
    return {
      ok: false,
      error: 'Cannot record a refund on a settled security deposit.',
    };
  }

  const transactionDate =
    typeof input.transactionDate === 'string'
      ? input.transactionDate.trim()
      : '';
  if (!isValidIsoDate(transactionDate)) {
    return {
      ok: false,
      error: 'Enter a valid refund date in YYYY-MM-DD format.',
    };
  }

  const parsedAmount = parseRupeesToPaise(input.amountRupeesInput, {
    allowZero: false,
    fieldLabel: 'Refund amount',
  });
  if (!parsedAmount.ok) {
    return { ok: false, error: parsedAmount.error };
  }

  if (
    typeof options.heldBalancePaise === 'number' &&
    parsedAmount.paise > options.heldBalancePaise
  ) {
    return {
      ok: false,
      error: 'Refund amount cannot exceed the current held balance.',
    };
  }

  const methodCode =
    typeof input.paymentMethodCode === 'string'
      ? input.paymentMethodCode.trim()
      : '';
  if (!methodCode) {
    return { ok: false, error: 'Select a refund payment method.' };
  }

  const selectedMethod = options.methods.find((m) => m.code === methodCode);
  if (!selectedMethod) {
    return {
      ok: false,
      error: 'Selected payment method is not recognized. Refresh and retry.',
    };
  }
  if (!selectedMethod.isActive) {
    return {
      ok: false,
      error: `${selectedMethod.label} is inactive. Choose an active payment method.`,
    };
  }

  const parsedRef = normalizeDepositReference(input.reference);
  if (!parsedRef.ok) {
    return { ok: false, error: parsedRef.error };
  }
  if (selectedMethod.requiresReference && !parsedRef.value) {
    return {
      ok: false,
      error: `${selectedMethod.label} requires a reference or transaction ID.`,
    };
  }

  const parsedReason = normalizeDepositReason(
    input.reason,
    false,
    'Refund notes'
  );
  if (!parsedReason.ok) {
    return { ok: false, error: parsedReason.error };
  }

  return {
    ok: true,
    value: {
      depositId,
      transactionDate,
      amountPaise: parsedAmount.paise,
      paymentMethodCode: selectedMethod.code,
      reference: parsedRef.value,
      reason: parsedReason.value,
    },
  };
}

export function validateReverseDepositTransactionInput(
  input: ReverseDepositTransactionInput,
  options?: {
    depositStatus?: SecurityDepositStatus;
    transactionStatus?: SecurityDepositTransactionStatus;
    transactionType?: SecurityDepositTransactionType;
    transactionAmountPaise?: number;
    heldBalancePaise?: number;
  }
):
  | {
      ok: true;
      value: { transactionId: string; reversalReason: string };
    }
  | { ok: false; error: string } {
  const transactionId =
    typeof input.transactionId === 'string' ? input.transactionId.trim() : '';
  if (!isValidUuid(transactionId)) {
    return { ok: false, error: 'Invalid deposit transaction selected.' };
  }

  if (options?.depositStatus && options.depositStatus !== 'open') {
    return {
      ok: false,
      error: 'Cannot reverse transactions on a settled security deposit.',
    };
  }

  if (options?.transactionStatus && options.transactionStatus !== 'posted') {
    return {
      ok: false,
      error: 'This deposit transaction has already been reversed.',
    };
  }

  if (
    options?.transactionType === 'receipt' &&
    typeof options.transactionAmountPaise === 'number' &&
    typeof options.heldBalancePaise === 'number'
  ) {
    const remaining = options.heldBalancePaise - options.transactionAmountPaise;
    if (remaining < 0) {
      return {
        ok: false,
        error:
          'Cannot reverse this receipt because held balance would drop below ₹0. Reverse deductions or refunds first.',
      };
    }
  }

  const reasonRes = validateReversalReasonText(input.reversalReason);
  if (!reasonRes.ok) {
    return { ok: false, error: reasonRes.error };
  }

  return {
    ok: true,
    value: {
      transactionId,
      reversalReason: reasonRes.reason,
    },
  };
}

export function validateSettleDepositInput(
  input: SettleSecurityDepositInput,
  options?: {
    depositStatus?: SecurityDepositStatus;
    heldBalancePaise?: number;
  }
):
  | {
      ok: true;
      value: { depositId: string; settlementNotes: string | null };
    }
  | { ok: false; error: string } {
  const depositId =
    typeof input.depositId === 'string' ? input.depositId.trim() : '';
  if (!isValidUuid(depositId)) {
    return { ok: false, error: 'Invalid security deposit selected.' };
  }

  if (options?.depositStatus && options.depositStatus !== 'open') {
    return {
      ok: false,
      error: 'This security deposit is already settled.',
    };
  }

  if (
    typeof options?.heldBalancePaise === 'number' &&
    options.heldBalancePaise !== 0
  ) {
    return {
      ok: false,
      error:
        'Security deposit can only be settled when held balance is ₹0. Record deductions or refund the remaining balance first.',
    };
  }

  const parsedNotes = normalizeOptionalDepositNotes(
    input.settlementNotes,
    DEPOSIT_SETTLEMENT_NOTES_MAX_LENGTH,
    'Settlement notes'
  );
  if (!parsedNotes.ok) {
    return { ok: false, error: parsedNotes.error };
  }

  return {
    ok: true,
    value: {
      depositId,
      settlementNotes: parsedNotes.value,
    },
  };
}

export function createCanonicalDepositReceiptSignature(params: {
  depositId: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  reason: string | null;
}): string {
  return JSON.stringify({
    depositId: params.depositId.trim().toLowerCase(),
    transactionDate: params.transactionDate.trim(),
    amountPaise: params.amountPaise,
    paymentMethodCode: params.paymentMethodCode.trim(),
    reference: params.reference === null ? null : params.reference.trim(),
    reason: params.reason === null ? null : params.reason.trim(),
  });
}
