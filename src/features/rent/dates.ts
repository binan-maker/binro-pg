import { RentCalculationError } from './types';

export interface IsoDateParts {
  year: number;
  month: number;
  day: number;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year)) {
    return false;
  }
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RentCalculationError(
      'INVALID_DATE',
      `Invalid year (${year}) or month (${month}) for calendar calculation.`,
    );
  }

  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseIsoDate(isoDate: string, fieldName = 'date'): IsoDateParts {
  if (typeof isoDate !== 'string') {
    throw new RentCalculationError('INVALID_DATE', `${fieldName} must be a YYYY-MM-DD string.`);
  }

  const trimmed = isoDate.trim();
  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (!match) {
    throw new RentCalculationError(
      'INVALID_DATE',
      `${fieldName} ("${isoDate}") must follow YYYY-MM-DD format.`,
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    throw new RentCalculationError('INVALID_DATE', `${fieldName} ("${isoDate}") has an invalid month.`);
  }

  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new RentCalculationError(
      'INVALID_DATE',
      `${fieldName} ("${isoDate}") is not a valid calendar date.`,
    );
  }

  return { year, month, day };
}

export function isValidIsoDate(isoDate: string): boolean {
  try {
    parseIsoDate(isoDate);
    return true;
  } catch {
    return false;
  }
}

export function formatIsoParts(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  const formatted = `${y}-${m}-${d}`;
  parseIsoDate(formatted);
  return formatted;
}

export function compareIsoDates(a: string, b: string): number {
  parseIsoDate(a, 'first date');
  parseIsoDate(b, 'second date');
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function minIsoDate(a: string, b: string): string {
  return compareIsoDates(a, b) <= 0 ? a : b;
}

export function maxIsoDate(a: string, b: string): string {
  return compareIsoDates(a, b) >= 0 ? a : b;
}

export function addDaysIso(isoDate: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new RentCalculationError('INVALID_DATE', 'Day offset must be an integer.');
  }
  const { year, month, day } = parseIsoDate(isoDate);
  const utc = Date.UTC(year, month - 1, day + days);
  const next = new Date(utc);
  return formatIsoParts(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

/**
 * Exact calendar day difference (endExclusive - startInclusive) in UTC-neutral integer days.
 */
export function diffDaysIso(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso, 'start date');
  const e = parseIsoDate(endIso, 'end date');
  const utcStart = Date.UTC(s.year, s.month - 1, s.day);
  const utcEnd = Date.UTC(e.year, e.month - 1, e.day);
  return Math.round((utcEnd - utcStart) / MS_PER_DAY);
}

export function getMonthStartIso(isoDate: string): string {
  const { year, month } = parseIsoDate(isoDate);
  return formatIsoParts(year, month, 1);
}

export function getNextMonthStartIso(isoDate: string): string {
  const { year, month } = parseIsoDate(isoDate);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return formatIsoParts(nextYear, nextMonth, 1);
}
