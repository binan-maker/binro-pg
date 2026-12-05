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
