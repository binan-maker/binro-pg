import { isValidIsoDate } from '@/features/rent/dates';
import type { AuthSessionStorageAdapter } from '@/lib/supabase/types';

import type { NormalizedPaymentAllocationItem } from './types';
import {
  createCanonicalReplacementPayloadSignature,
  isValidUuid,
} from './validation';

export type PendingReplacementPaymentPhase = 'in_flight' | 'ambiguous';

export interface PersistedPendingReplacementPaymentRecord {
  version: 1;
  userId: string;
  propertyId: string;
  supersedesPaymentId: string;
  tenantId: string;
  stayId: string;
  signature: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  allocations: NormalizedPaymentAllocationItem[] | null;
  phase: PendingReplacementPaymentPhase;
  isAmbiguousUnresolved: boolean;
  createdAt: string;
  updatedAt: string;
  ambiguousAt: string | null;
}

export type ReadPendingReplacementPaymentResult =
  | { status: 'empty' }
  | { status: 'ok'; record: PersistedPendingReplacementPaymentRecord }
  | { status: 'corrupt'; error: string }
  | { status: 'storage_error'; error: string };

export type WritePendingReplacementPaymentResult =
  | { ok: true }
  | { ok: false; error: string };

export type ClearPendingReplacementPaymentResult =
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

/**
 * Builds a deterministic, collision-free, SecureStore-safe key scoped strictly
 * to the active (userId, propertyId) pair for pending replacement submissions.
 */
export function buildPendingReplacementPaymentStorageKey(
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

  return `pay_r1_${encodeScopeSegment(userId)}_${encodeScopeSegment(propertyId)}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseAllocations(
  raw: unknown,
  paymentAmountPaise: number
): { ok: true; value: NormalizedPaymentAllocationItem[] | null } | { ok: false } {
  if (raw === null) {
    return { ok: true, value: null };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false };
  }

  const seen = new Set<string>();
  const normalized: NormalizedPaymentAllocationItem[] = [];
  let total = 0;

  for (const item of raw) {
    if (!isPlainRecord(item)) {
      return { ok: false };
    }
    const periodId = item.billing_period_id;
    const amount = item.amount_paise;
    if (
      typeof periodId !== 'string' ||
      !isValidUuid(periodId) ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      return { ok: false };
    }
    const cleanPeriodId = periodId.trim();
    const dedupeKey = cleanPeriodId.toLowerCase();
    if (seen.has(dedupeKey)) {
      return { ok: false };
    }
    seen.add(dedupeKey);
    total += amount;
    if (!Number.isSafeInteger(total) || total > paymentAmountPaise) {
      return { ok: false };
    }
    normalized.push({
      billing_period_id: cleanPeriodId,
      amount_paise: amount,
    });
  }

  normalized.sort((a, b) =>
    a.billing_period_id.localeCompare(b.billing_period_id)
  );
  return { ok: true, value: normalized };
}

export function parsePersistedPendingReplacementPayment(
  raw: string,
  expectedUserId: string,
  expectedPropertyId: string
):
  | { status: 'ok'; record: PersistedPendingReplacementPaymentRecord }
  | { status: 'corrupt'; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupt',
      error:
        'Stored replacement payment recovery data could not be parsed safely. New replacement submissions are locked until storage is verified.',
    };
  }

  if (!isPlainRecord(parsed) || parsed.version !== 1) {
    return {
      status: 'corrupt',
      error:
        'Stored replacement payment recovery data has an unrecognized format. New replacement submissions are locked until storage is verified.',
    };
  }

  const {
    userId,
    propertyId,
    supersedesPaymentId,
    tenantId,
    stayId,
    signature,
    paymentDate,
    amountPaise,
    paymentMethodCode,
    reference,
    notes,
    allocations,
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
        'Stored replacement payment recovery record does not match the active property or account context.',
    };
  }

  if (
    typeof supersedesPaymentId !== 'string' ||
    !isValidUuid(supersedesPaymentId) ||
    typeof tenantId !== 'string' ||
    !isValidUuid(tenantId) ||
    typeof stayId !== 'string' ||
    !isValidUuid(stayId) ||
    typeof signature !== 'string' ||
    signature.length === 0 ||
    typeof paymentDate !== 'string' ||
    !isValidIsoDate(paymentDate) ||
    typeof amountPaise !== 'number' ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0 ||
    typeof paymentMethodCode !== 'string' ||
    paymentMethodCode.trim().length === 0 ||
    (reference !== null && typeof reference !== 'string') ||
    (notes !== null && typeof notes !== 'string') ||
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
        'Stored replacement payment recovery data is incomplete or corrupted. New replacement submissions are locked until storage is verified.',
    };
  }

  const parsedAllocs = parseAllocations(allocations, amountPaise);
  if (!parsedAllocs.ok) {
    return {
      status: 'corrupt',
      error:
        'Stored replacement allocation recovery data is invalid. New replacement submissions are locked until storage is verified.',
    };
  }

  const cleanSupersedesPaymentId = supersedesPaymentId.trim();
  const cleanMethodCode = paymentMethodCode.trim();
  const expectedSignature = createCanonicalReplacementPayloadSignature({
    supersedesPaymentId: cleanSupersedesPaymentId,
    paymentDate: paymentDate.trim(),
    amountPaise,
    paymentMethodCode: cleanMethodCode,
    reference,
    notes,
    allocations: parsedAllocs.value,
  });

  if (signature !== expectedSignature) {
    return {
      status: 'corrupt',
      error:
        'Stored replacement recovery signature failed integrity verification. New replacement submissions are locked.',
    };
  }

  return {
    status: 'ok',
    record: {
      version: 1,
      userId,
      propertyId,
      supersedesPaymentId: cleanSupersedesPaymentId,
      tenantId: tenantId.trim(),
      stayId: stayId.trim(),
      signature,
      paymentDate: paymentDate.trim(),
      amountPaise,
      paymentMethodCode: cleanMethodCode,
      reference,
      notes,
      allocations: parsedAllocs.value,
      phase,
      isAmbiguousUnresolved,
      createdAt: createdAt.trim(),
      updatedAt: updatedAt.trim(),
      ambiguousAt: ambiguousAt ? ambiguousAt.trim() : null,
    },
  };
}

export async function readPendingReplacementPayment(
  storage: AuthSessionStorageAdapter,
  userId: string,
  propertyId: string
): Promise<ReadPendingReplacementPaymentResult> {
  const key = buildPendingReplacementPaymentStorageKey(userId, propertyId);
  if (!key) {
    return {
      status: 'storage_error',
      error:
        'Unable to verify pending replacement payment recovery state because the active property or account context is invalid.',
    };
  }

  let raw: string | null;
  try {
    raw = await storage.getItem(key);
  } catch {
    return {
      status: 'storage_error',
      error:
        'Secure device storage could not be read to verify pending replacement payments. New replacement submissions are locked until storage access succeeds.',
    };
  }

  if (raw === null) {
    return { status: 'empty' };
  }

  return parsePersistedPendingReplacementPayment(raw, userId, propertyId);
}

export async function writePendingReplacementPayment(
  storage: AuthSessionStorageAdapter,
  record: PersistedPendingReplacementPaymentRecord
): Promise<WritePendingReplacementPaymentResult> {
  const key = buildPendingReplacementPaymentStorageKey(
    record.userId,
    record.propertyId
  );
  if (!key) {
    return {
      ok: false,
      error:
        'Unable to persist replacement recovery lock because the active property or account context is invalid.',
    };
  }

  try {
    await storage.setItem(key, JSON.stringify(record));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Could not save the replacement recovery lock to secure device storage. Replacement submission was stopped before sending to prevent duplicate operations.',
    };
  }
}

export async function clearPendingReplacementPayment(
  storage: AuthSessionStorageAdapter,
  userId: string,
  propertyId: string
): Promise<ClearPendingReplacementPaymentResult> {
  const key = buildPendingReplacementPaymentStorageKey(userId, propertyId);
  if (!key) {
    return {
      ok: false,
      error:
        'Unable to clear replacement recovery storage because the active property or account context is invalid.',
    };
  }

  try {
    await storage.removeItem(key);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'Replacement status was confirmed, but local recovery storage cleanup failed. Retry storage check before recording another replacement.',
    };
  }
}
