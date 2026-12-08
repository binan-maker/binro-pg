import { isValidUuid } from '@/features/payments/validation';
import { isValidIsoDate } from '@/features/rent/dates';
import type { AuthSessionStorageAdapter } from '@/lib/supabase/types';

import {
  DEPOSIT_IDEMPOTENCY_KEY_MAX_LENGTH,
  createCanonicalDepositReceiptSignature,
} from './validation';

export type PendingDepositReceiptPhase = 'in_flight' | 'ambiguous';

export interface PersistedPendingDepositReceiptRecord {
  version: 1;
  userId: string;
  propertyId: string;
  depositId: string;
  signature: string;
  idempotencyKey: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  reason: string | null;
  phase: PendingDepositReceiptPhase;
  isAmbiguousUnresolved: boolean;
  createdAt: string;
  updatedAt: string;
  ambiguousAt: string | null;
}

export type ReadPendingDepositReceiptResult =
  | { status: 'empty' }
  | { status: 'ok'; record: PersistedPendingDepositReceiptRecord }
  | { status: 'corrupt'; error: string }
  | { status: 'storage_error'; error: string };

export type WritePendingDepositReceiptResult =
  | { ok: true }
  | { ok: false; error: string };

export type ClearPendingDepositReceiptResult =
  | { ok: true }
  | { ok: false; error: string };

function encodeScopeSegment(value: string): string {
  const trimmed = value.trim();
  if (isValidUuid(trimmed)) {
    return trimmed.toLowerCase().replace(/-/g, '');
  }
  const bytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(trimmed)
      : Uint8Array.from(Buffer.from(trimmed, 'utf8'));
  let hex = 'h_';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function buildPendingDepositReceiptStorageKey(
  userId: string,
  propertyId: string
): string | null {
  if (
    typeof userId !== 'string' ||
    typeof propertyId !== 'string' ||
    userId.trim().length === 0 ||
    propertyId.trim().length === 0
  ) {
    return null;
  }

  return `dep_r1_${encodeScopeSegment(userId)}_${encodeScopeSegment(propertyId)}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parsePersistedPendingDepositReceipt(
  raw: string,
  expectedUserId: string,
  expectedPropertyId: string
):
  | { status: 'ok'; record: PersistedPendingDepositReceiptRecord }
  | { status: 'corrupt'; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupt',
      error:
        'Stored deposit receipt recovery data could not be parsed safely. New deposit receipts are locked until storage is verified.',
    };
  }

  if (!isPlainRecord(parsed) || parsed.version !== 1) {
    return {
      status: 'corrupt',
      error:
        'Stored deposit receipt recovery data has an unrecognized format. New deposit receipts are locked until storage is verified.',
    };
  }

  const {
    userId,
    propertyId,
    depositId,
    signature,
    idempotencyKey,
    transactionDate,
    amountPaise,
    paymentMethodCode,
    reference,
    reason,
    phase,
    isAmbiguousUnresolved,
    createdAt,
    updatedAt,
    ambiguousAt,
  } = parsed;

  if (
    typeof userId !== 'string' ||
    typeof propertyId !== 'string' ||
    userId !== expectedUserId ||
    propertyId !== expectedPropertyId
  ) {
    return {
      status: 'corrupt',
      error:
        'Stored deposit receipt recovery record does not match the active property or account context.',
    };
  }

  if (
    typeof depositId !== 'string' ||
    !isValidUuid(depositId) ||
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.trim().length === 0 ||
    idempotencyKey.length > DEPOSIT_IDEMPOTENCY_KEY_MAX_LENGTH ||
    typeof signature !== 'string' ||
    signature.length === 0 ||
    typeof transactionDate !== 'string' ||
    !isValidIsoDate(transactionDate) ||
    typeof amountPaise !== 'number' ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0 ||
    typeof paymentMethodCode !== 'string' ||
    paymentMethodCode.trim().length === 0 ||
    (reference !== null && typeof reference !== 'string') ||
    (reason !== null && typeof reason !== 'string') ||
    (phase !== 'in_flight' && phase !== 'ambiguous') ||
    typeof isAmbiguousUnresolved !== 'boolean' ||
    typeof createdAt !== 'string' ||
    createdAt.trim().length === 0 ||
    typeof updatedAt !== 'string' ||
    updatedAt.trim().length === 0 ||
    (ambiguousAt !== null && typeof ambiguousAt !== 'string')
  ) {
    return {
      status: 'corrupt',
      error:
        'Stored deposit receipt recovery data is incomplete or corrupted. New deposit receipts are locked until storage is verified.',
    };
  }

  const cleanDepositId = depositId.trim();
  const cleanMethodCode = paymentMethodCode.trim();
  const cleanDate = transactionDate.trim();
  const expectedSignature = createCanonicalDepositReceiptSignature({
    depositId: cleanDepositId,
    transactionDate: cleanDate,
    amountPaise,
    paymentMethodCode: cleanMethodCode,
    reference,
    reason,
  });

  if (signature !== expectedSignature) {
    return {
      status: 'corrupt',
      error:
        'Stored deposit receipt recovery signature failed integrity verification. New deposit receipts are locked.',
    };
  }

  return {
    status: 'ok',
    record: {
      version: 1,
      userId,
      propertyId,
      depositId: cleanDepositId,
      signature,
      idempotencyKey: idempotencyKey.trim(),
      transactionDate: cleanDate,
      amountPaise,
      paymentMethodCode: cleanMethodCode,
      reference,
      reason,
      phase,
      isAmbiguousUnresolved,
      createdAt: createdAt.trim(),
      updatedAt: updatedAt.trim(),
      ambiguousAt: ambiguousAt ? ambiguousAt.trim() : null,
    },
  };
}

export async function readPendingDepositReceipt(
  storage: AuthSessionStorageAdapter,
  userId: string,
  propertyId: string
): Promise<ReadPendingDepositReceiptResult> {
  const key = buildPendingDepositReceiptStorageKey(userId, propertyId);
  if (!key) {
    return {
      status: 'storage_error',
      error:
        'Unable to verify pending deposit receipt state because the active property or account context is invalid.',
    };
  }

  let raw: string | null;
  try {
    raw = await storage.getItem(key);
  } catch {
    return {
      status: 'storage_error',
      error:
        'Secure device storage could not be read to verify pending deposit receipts. New receipts are locked until storage access succeeds.',
    };
  }

  if (raw === null) {
    return { status: 'empty' };
  }

  return parsePersistedPendingDepositReceipt(raw, userId, propertyId);
}

export async function writePendingDepositReceipt(
  storage: AuthSessionStorageAdapter,
  record: PersistedPendingDepositReceiptRecord
): Promise<WritePendingDepositReceiptResult> {
  const key = buildPendingDepositReceiptStorageKey(
    record.userId,
    record.propertyId
  );
  if (!key) {
    return {
      ok: false,
      error:
        'Unable to persist deposit receipt recovery lock because the active property or account context is invalid.',
    };
  }

  try {
    await storage.setItem(key, JSON.stringify(record));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Could not save the deposit receipt recovery lock to secure device storage. Submission was stopped to prevent duplicate receipts.',
    };
  }
}

export async function clearPendingDepositReceipt(
  storage: AuthSessionStorageAdapter,
  userId: string,
  propertyId: string
): Promise<ClearPendingDepositReceiptResult> {
  const key = buildPendingDepositReceiptStorageKey(userId, propertyId);
  if (!key) {
    return {
      ok: false,
      error:
        'Unable to clear deposit receipt recovery storage because the active property or account context is invalid.',
    };
  }

  try {
    await storage.removeItem(key);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Deposit receipt was confirmed, but local recovery storage cleanup failed. Retry storage check before recording another receipt.',
    };
  }
}
