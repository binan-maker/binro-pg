import { compareIsoDates, formatIsoParts, isValidIsoDate } from '@/features/rent/dates';

const IST_OFFSET_MINUTES = 330;
const MS_PER_MINUTE = 60_000;

/**
 * Returns today's calendar date (YYYY-MM-DD) in Indian Standard Time (`Asia/Kolkata`, UTC+05:30).
 * Uses fixed +05:30 arithmetic rather than `toISOString().slice(0, 10)` so late-night/early-morning
 * IST boundaries never drift to the wrong UTC calendar day.
 */
export function getTodayIndianIsoDate(now: Date = new Date()): string {
  const istMillis = now.getTime() + IST_OFFSET_MINUTES * MS_PER_MINUTE;
  const istShifted = new Date(istMillis);
  return formatIsoParts(
    istShifted.getUTCFullYear(),
    istShifted.getUTCMonth() + 1,
    istShifted.getUTCDate()
  );
}

/**
 * Returns yesterday's calendar date (YYYY-MM-DD) in IST.
 */
export function getYesterdayIndianIsoDate(now: Date = new Date()): string {
  const istMillis = now.getTime() + (IST_OFFSET_MINUTES - 24 * 60) * MS_PER_MINUTE;
  const istShifted = new Date(istMillis);
  return formatIsoParts(
    istShifted.getUTCFullYear(),
    istShifted.getUTCMonth() + 1,
    istShifted.getUTCDate()
  );
}

export type StayDateValidationResult =
  | { ok: true; date: string }
  | { ok: false; error: string };

/**
 * Validates a stay event date (`check_in_date`, `transfer_date`, `check_out_date`)
 * against `YYYY-MM-DD`, IST today's ceiling, and optional lower bound (`minDate`).
 */
export function validateStayIsoDate(params: {
  rawDate: string;
  fieldLabel: string;
  todayIst?: string;
  minDate?: string | null;
  minDateLabel?: string;
}): StayDateValidationResult {
  const trimmed = typeof params.rawDate === 'string' ? params.rawDate.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: `${params.fieldLabel} is required in YYYY-MM-DD format.`,
    };
  }

  if (!isValidIsoDate(trimmed)) {
    return {
      ok: false,
      error: `${params.fieldLabel} must be a valid calendar date (YYYY-MM-DD).`,
    };
  }

  const today = params.todayIst ?? getTodayIndianIsoDate();
  if (compareIsoDates(trimmed, today) > 0) {
    return {
      ok: false,
      error: `${params.fieldLabel} cannot be a future date (IST).`,
    };
  }

  if (params.minDate && isValidIsoDate(params.minDate)) {
    if (compareIsoDates(trimmed, params.minDate) < 0) {
      return {
        ok: false,
        error: `${params.fieldLabel} cannot be earlier than ${params.minDateLabel ?? 'the stay check-in date'}.`,
      };
    }
  }

  return { ok: true, date: trimmed };
}
