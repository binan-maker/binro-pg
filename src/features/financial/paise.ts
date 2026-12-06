import { formatPaiseInr } from '@/utils/format';

import type { PaiseParseOptions, PaiseParseResult } from './types';

export { formatPaiseInr };

const MAX_SAFE_PAISE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const RUPEE_INPUT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses a human-entered INR decimal string (e.g. "8500", "8500.5", "8,500.50")
 * into exact integer paise using pure string + BigInt arithmetic.
 *
 * Strictly avoids floating-point conversion (`Number(val) * 100` / `parseFloat`).
 */
export function parseRupeesToPaise(
  rawInput: string,
  options: PaiseParseOptions = {}
): PaiseParseResult {
  const fieldLabel = options.fieldLabel ?? 'Amount';
  const allowZero = options.allowZero === true;

  if (typeof rawInput !== 'string') {
    return { ok: false, error: `${fieldLabel} is required.` };
  }

  let normalized = rawInput.trim();
  if (normalized.startsWith('₹')) {
    normalized = normalized.slice(1).trim();
  }
  normalized = normalized.replaceAll(',', '').trim();

  if (!normalized) {
    return { ok: false, error: `${fieldLabel} is required.` };
  }

  if (normalized.startsWith('-')) {
    return {
      ok: false,
      error: `${fieldLabel} cannot be negative.`,
    };
  }

  const match = RUPEE_INPUT_PATTERN.exec(normalized);
  if (!match) {
    return {
      ok: false,
      error: `${fieldLabel} must be a valid INR amount with up to 2 decimal places (for example, 8500 or 8500.50).`,
    };
  }

  const wholePart = match[1];
  const fracPadded = (match[2] ?? '').padEnd(2, '0');
  const totalPaiseBigInt = BigInt(wholePart) * 100n + BigInt(fracPadded);

  if (!allowZero && totalPaiseBigInt <= 0n) {
    return {
      ok: false,
      error: `${fieldLabel} must be greater than ₹0.`,
    };
  }

  if (totalPaiseBigInt > MAX_SAFE_PAISE_BIGINT) {
    return {
      ok: false,
      error: `${fieldLabel} exceeds the supported numeric range.`,
    };
  }

  return {
    ok: true,
    paise: Number(totalPaiseBigInt),
  };
}

/**
 * Formats integer paise into a plain decimal string (without currency symbol or grouping)
 * suitable for pre-populating editable text inputs.
 */
export function formatPaiseForInput(amountPaise: number): string {
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 0) {
    return '';
  }
  const big = BigInt(amountPaise);
  const whole = big / 100n;
  const remainder = big % 100n;
  if (remainder === 0n) {
    return whole.toString();
  }
  return `${whole.toString()}.${remainder.toString().padStart(2, '0')}`;
}

export function addPaiseSafe(values: readonly number[]): number {
  let sum = 0n;
  for (const val of values) {
    if (!Number.isSafeInteger(val)) {
      throw new RangeError('Paise value must be a safe integer.');
    }
    sum += BigInt(val);
  }
  if (sum < -MAX_SAFE_PAISE_BIGINT || sum > MAX_SAFE_PAISE_BIGINT) {
    throw new RangeError('Summed paise amount exceeds Number.MAX_SAFE_INTEGER.');
  }
  return Number(sum);
}

export function subtractPaiseNonNegativeSafe(
  minuendPaise: number,
  subtrahendPaise: number
): number {
  if (!Number.isSafeInteger(minuendPaise) || !Number.isSafeInteger(subtrahendPaise)) {
    throw new RangeError('Paise operands must be safe integers.');
  }
  const diff = BigInt(minuendPaise) - BigInt(subtrahendPaise);
  if (diff <= 0n) {
    return 0;
  }
  if (diff > MAX_SAFE_PAISE_BIGINT) {
    throw new RangeError('Remaining paise amount exceeds Number.MAX_SAFE_INTEGER.');
  }
  return Number(diff);
}
