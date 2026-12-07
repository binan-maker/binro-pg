/**
 * Formatting helpers for Indian PG operations.
 * Pure presentation utilities only — no rent or financial calculations.
 */

export function formatInr(amountInRupees: number): string {
  const safeAmount = Number.isFinite(amountInRupees) ? amountInRupees : 0;

  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(safeAmount);
  } catch {
    return `₹${Math.round(safeAmount)}`;
  }
}

export function formatIndianDate(dateInput: Date | string | number): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  }
}

export function formatIndianNumericDate(dateInput: Date | string | number): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatIndianPhoneDisplay(digits: string): string {
  const cleaned = digits.replace(/\D/g, '').slice(0, 10);
  if (cleaned.length <= 5) {
    return cleaned ? `+91 ${cleaned}` : '';
  }
  return `+91 ${cleaned.slice(0, 5)} ${cleaned.slice(5)}`;
}

/**
 * Formats an integer amount in paise (1 INR = 100 paise) cleanly in en-IN grouping
 * without floating-point rounding drift.
 */
export function formatPaiseInr(amountPaise: number): string {
  if (!Number.isFinite(amountPaise) || !Number.isSafeInteger(amountPaise)) {
    return '₹0';
  }

  const isNegative = amountPaise < 0;
  const absPaise = Math.abs(amountPaise);
  const wholeRupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  let groupedRupees: string;
  try {
    groupedRupees = new Intl.NumberFormat('en-IN', {
      maximumFractionDigits: 0,
    }).format(wholeRupees);
  } catch {
    groupedRupees = String(wholeRupees);
  }

  const sign = isNegative ? '-' : '';
  if (remainderPaise === 0) {
    return `${sign}₹${groupedRupees}`;
  }

  return `${sign}₹${groupedRupees}.${String(remainderPaise).padStart(2, '0')}`;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Formats an ISO YYYY-MM-DD calendar date directly without local timezone shifts.
 */
export function formatIsoDateToIndian(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    return '—';
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return '—';
  }

  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() + 1 !== month ||
    utcCheck.getUTCDate() !== day
  ) {
    return '—';
  }

  return `${String(day).padStart(2, '0')} ${SHORT_MONTHS[month - 1]} ${year}`;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Formats an ISO timestamp strictly in IST (Asia/Kolkata) for financial audit display.
 * Returns '—' for empty or invalid timestamps.
 */
export function formatIndianDateTimeIst(
  isoTimestamp: string | null | undefined
): string {
  if (typeof isoTimestamp !== 'string' || isoTimestamp.trim().length === 0) {
    return '—';
  }

  const parsedMs = Date.parse(isoTimestamp.trim());
  if (!Number.isFinite(parsedMs)) {
    return '—';
  }

  const date = new Date(parsedMs);

  try {
    const formatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const parts = formatter.formatToParts(date);
    const byType = new Map<string, string>();
    for (const part of parts) {
      if (part.type !== 'literal') {
        byType.set(part.type, part.value);
      }
    }

    const day = byType.get('day');
    const month = byType.get('month');
    const year = byType.get('year');
    const hour = byType.get('hour');
    const minute = byType.get('minute');
    const dayPeriod = byType.get('dayPeriod');

    if (day && month && year && hour && minute && dayPeriod) {
      const normalizedDay = day.padStart(2, '0');
      const normalizedHour = hour.padStart(2, '0');
      const normalizedMinute = minute.padStart(2, '0');
      const normalizedPeriod = dayPeriod.trim().toUpperCase();
      return `${normalizedDay} ${month} ${year}, ${normalizedHour}:${normalizedMinute} ${normalizedPeriod} IST`;
    }
  } catch {
    // Fallback to deterministic UTC+05:30 arithmetic below.
  }

  const istDate = new Date(parsedMs + IST_OFFSET_MS);
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  const month = SHORT_MONTHS[istDate.getUTCMonth()] ?? 'Jan';
  const year = istDate.getUTCFullYear();
  const hours24 = istDate.getUTCHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hourStr = String(hours12).padStart(2, '0');
  const minuteStr = String(istDate.getUTCMinutes()).padStart(2, '0');

  return `${day} ${month} ${year}, ${hourStr}:${minuteStr} ${period} IST`;
}

