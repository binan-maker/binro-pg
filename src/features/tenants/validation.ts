import type {
  CreateTenantInput,
  TenantStayAvailabilityStatus,
  TenantStayRecord,
  UpdateTenantInput,
} from './types';

export const TENANT_NAME_MAX_LENGTH = 120;
export const EMERGENCY_CONTACT_NAME_MAX_LENGTH = 120;
export const TENANT_NOTES_MAX_LENGTH = 1000;
export const TENANT_SEARCH_MAX_LENGTH = 100;

export type TenantFormFieldName =
  | 'fullName'
  | 'phone'
  | 'alternatePhone'
  | 'emergencyContactName'
  | 'emergencyContactPhone'
  | 'notes';

export interface ValidatedTenantFormValues {
  fullName: string;
  phoneE164: string | null;
  alternatePhoneE164: string | null;
  emergencyContactName: string | null;
  emergencyContactPhoneE164: string | null;
  notes: string | null;
}

export type TenantValidationResult =
  | {
      isValid: true;
      value: ValidatedTenantFormValues;
    }
  | {
      isValid: false;
      fieldErrors: Partial<Record<TenantFormFieldName, string>>;
      summaryError: string;
    };

export type OptionalPhoneNormalizationResult =
  | {
      ok: true;
      e164: string | null;
    }
  | {
      ok: false;
      error: string;
    };

const ALLOWED_PHONE_CHARS_PATTERN = /^[+0-9\s()-]+$/;
const INDIAN_10_DIGIT_PATTERN = /^[6-9]\d{9}$/;
const INDIAN_11_DIGIT_ZERO_PATTERN = /^0[6-9]\d{9}$/;
const STRICT_E164_PATTERN = /^\+[1-9]\d{6,14}$/;

/**
 * Matches Stage 03 `app_private.normalize_tenant_phone_e164` exactly:
 * - Blank/null -> `null`
 * - Rejects malformed punctuation (`-` leading/trailing, `--`, non-leading `+`,
 *   `+` followed immediately by separator, unbalanced/empty/non-digit parens)
 * - Accepts 10-digit Indian mobile (`^[6-9]\d{9}$`) -> `+91XXXXXXXXXX`
 * - Accepts 11-digit zero-prefixed Indian mobile (`^0[6-9]\d{9}$`) -> `+91XXXXXXXXXX`
 * - Accepts explicit `+`-prefixed E.164 (`^\+[1-9]\d{6,14}$`)
 */
export function normalizeOptionalTenantPhone(
  rawPhone: string | null | undefined,
  fieldLabel = 'Phone number'
): OptionalPhoneNormalizationResult {
  if (rawPhone === null || rawPhone === undefined) {
    return { ok: true, e164: null };
  }

  const trimmed = rawPhone.trim();
  if (trimmed.length === 0) {
    return { ok: true, e164: null };
  }

  if (!ALLOWED_PHONE_CHARS_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error: `${fieldLabel} can contain only digits, +, spaces, hyphens, and parentheses.`,
    };
  }

  const plusAfterFirst = trimmed.slice(1).includes('+');
  const hasMalformedPunctuation =
    trimmed.startsWith('-') ||
    trimmed.endsWith('-') ||
    trimmed.includes('--') ||
    plusAfterFirst ||
    /^\+[\s()-]/.test(trimmed) ||
    /[()]/.test(trimmed.replace(/\([0-9]+\)/g, ''));

  if (hasMalformedPunctuation) {
    return {
      ok: false,
      error: `${fieldLabel} has invalid punctuation or + placement.`,
    };
  }

  const cleaned = trimmed.replace(/[\s()-]+/g, '');

  if (INDIAN_10_DIGIT_PATTERN.test(cleaned)) {
    return { ok: true, e164: `+91${cleaned}` };
  }

  if (INDIAN_11_DIGIT_ZERO_PATTERN.test(cleaned)) {
    return { ok: true, e164: `+91${cleaned.slice(1)}` };
  }

  if (STRICT_E164_PATTERN.test(cleaned)) {
    return { ok: true, e164: cleaned };
  }

  return {
    ok: false,
    error: `${fieldLabel} must be a 10-digit Indian mobile number (starting with 6-9) or valid +country code format.`,
  };
}

/**
 * Normalizes optional text fields (`emergency_contact_name`, `notes`) so
 * whitespace-only values collapse to `null` (matching DB non-empty check constraints).
 */
export function normalizeOptionalTextField(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function validateTenantFormInput(
  input: CreateTenantInput | Omit<UpdateTenantInput, 'tenantId'>
): TenantValidationResult {
  const fieldErrors: Partial<Record<TenantFormFieldName, string>> = {};

  const fullName =
    typeof input.fullName === 'string' ? input.fullName.trim() : '';
  if (!fullName) {
    fieldErrors.fullName = 'Resident full name is required.';
  } else if (fullName.length > TENANT_NAME_MAX_LENGTH) {
    fieldErrors.fullName = `Full name must be ${TENANT_NAME_MAX_LENGTH} characters or less.`;
  }

  const phoneResult = normalizeOptionalTenantPhone(input.phone, 'Primary phone');
  if (!phoneResult.ok) {
    fieldErrors.phone = phoneResult.error;
  }

  const alternatePhoneResult = normalizeOptionalTenantPhone(
    input.alternatePhone,
    'Alternate phone'
  );
  if (!alternatePhoneResult.ok) {
    fieldErrors.alternatePhone = alternatePhoneResult.error;
  }

  const emergencyContactName = normalizeOptionalTextField(
    input.emergencyContactName
  );
  if (
    emergencyContactName !== null &&
    emergencyContactName.length > EMERGENCY_CONTACT_NAME_MAX_LENGTH
  ) {
    fieldErrors.emergencyContactName = `Emergency contact name must be ${EMERGENCY_CONTACT_NAME_MAX_LENGTH} characters or less.`;
  }

  const emergencyContactPhoneResult = normalizeOptionalTenantPhone(
    input.emergencyContactPhone,
    'Emergency contact phone'
  );
  if (!emergencyContactPhoneResult.ok) {
    fieldErrors.emergencyContactPhone = emergencyContactPhoneResult.error;
  }

  const notes = normalizeOptionalTextField(input.notes);
  if (notes !== null && notes.length > TENANT_NOTES_MAX_LENGTH) {
    fieldErrors.notes = `Notes must be ${TENANT_NOTES_MAX_LENGTH} characters or less.`;
  }

  const firstError =
    fieldErrors.fullName ??
    fieldErrors.phone ??
    fieldErrors.alternatePhone ??
    fieldErrors.emergencyContactName ??
    fieldErrors.emergencyContactPhone ??
    fieldErrors.notes;

  if (
    firstError ||
    !phoneResult.ok ||
    !alternatePhoneResult.ok ||
    !emergencyContactPhoneResult.ok
  ) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the highlighted tenant details.',
    };
  }

  return {
    isValid: true,
    value: {
      fullName,
      phoneE164: phoneResult.e164,
      alternatePhoneE164: alternatePhoneResult.e164,
      emergencyContactName,
      emergencyContactPhoneE164: emergencyContactPhoneResult.e164,
      notes,
    },
  };
}

export function validateTenantArchivePrecondition(params: {
  stayStatus: TenantStayAvailabilityStatus;
  activeStay: TenantStayRecord | null;
}): { ok: true } | { ok: false; error: string } {
  if (params.stayStatus !== 'ready') {
    return {
      ok: false,
      error:
        'Stay status could not be verified. Retry loading tenant stay status before archiving.',
    };
  }

  if (params.activeStay) {
    return {
      ok: false,
      error:
        'This tenant currently has an active stay and cannot be archived until they are checked out.',
    };
  }

  return { ok: true };
}

/**
 * Sanitizes free-text search input before embedding in PostgREST `.or()` / `.ilike()` filters.
 * Escapes SQL LIKE wildcards (`%`, `_`, `\`) and strips PostgREST filter delimiters (`,`, `(`, `)`).
 */
export function sanitizeTenantSearchTerm(rawQuery: string): string {
  const trimmed = rawQuery.trim().slice(0, TENANT_SEARCH_MAX_LENGTH);
  if (!trimmed) {
    return '';
  }

  return trimmed
    .replace(/[,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

/**
 * Extracts a compact digit sequence for phone search matching when the query
 * looks like a phone fragment (e.g., "98765 43210" -> "9876543210").
 */
export function extractSearchPhoneDigits(rawQuery: string): string {
  const trimmed = rawQuery.trim().slice(0, TENANT_SEARCH_MAX_LENGTH);
  if (!trimmed || !/^[+0-9\s()-]+$/.test(trimmed)) {
    return '';
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3) {
    return '';
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Formats E.164 phone numbers cleanly for UI display without leaking to logs.
 */
export function formatTenantPhoneDisplay(phoneE164: string | null | undefined): string {
  if (!phoneE164) {
    return 'Not provided';
  }
  const indianMatch = /^\+91([6-9]\d{4})(\d{5})$/.exec(phoneE164);
  if (indianMatch) {
    return `+91 ${indianMatch[1]} ${indianMatch[2]}`;
  }
  return phoneE164;
}
