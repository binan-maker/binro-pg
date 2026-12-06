import type { TenantStayStatus } from '@/features/tenants/types';

import { validateStayIsoDate } from './dates';
import type {
  AllocateTenantInput,
  AvailableBedOption,
  StayRecord,
  TransferTenantInput,
  UpdateActiveStayNotesInput,
  VacateStayInput,
} from './types';

export const STAY_NOTES_MAX_LENGTH = 1000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  return UUID_PATTERN.test(value.trim());
}

export function normalizeRouteUuidParam(
  raw: string | string[] | undefined
): { provided: boolean; valid: boolean; value: string } {
  const first = Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
  const trimmed = first.trim();
  if (!trimmed) {
    return { provided: false, valid: false, value: '' };
  }
  return {
    provided: true,
    valid: isValidUuid(trimmed),
    value: trimmed,
  };
}

export type StayNotesNormalizationResult =
  | { ok: true; notes: string | null }
  | { ok: false; error: string };

/**
 * Normalizes optional stay notes matching Stage 03 `tenant_stays_notes_not_empty_chk`:
 * - Leading/trailing whitespace is trimmed
 * - Empty or whitespace-only values collapse to `null` (prevents 23514 on transfer_tenant_bed)
 * - Maximum length 1,000 characters
 */
export function normalizeStayNotes(
  rawNotes: string | null | undefined
): StayNotesNormalizationResult {
  if (rawNotes === null || rawNotes === undefined) {
    return { ok: true, notes: null };
  }
  if (typeof rawNotes !== 'string') {
    return { ok: false, error: 'Notes must be valid text.' };
  }
  const trimmed = rawNotes.trim();
  if (trimmed.length === 0) {
    return { ok: true, notes: null };
  }
  if (trimmed.length > STAY_NOTES_MAX_LENGTH) {
    return {
      ok: false,
      error: `Notes must be ${STAY_NOTES_MAX_LENGTH} characters or less.`,
    };
  }
  return { ok: true, notes: trimmed };
}

export type StayFormFieldErrorKey =
  | 'tenantId'
  | 'bedId'
  | 'targetBedId'
  | 'checkInDate'
  | 'transferDate'
  | 'checkOutDate'
  | 'notes';

export type StayValidationResult<T> =
  | { isValid: true; value: T }
  | {
      isValid: false;
      fieldErrors: Partial<Record<StayFormFieldErrorKey, string>>;
      summaryError: string;
    };

export interface ValidatedAllocationValues {
  tenantId: string;
  bedId: string;
  checkInDate: string;
  notes: string | null;
}

export function validateAllocationInput(
  input: AllocateTenantInput,
  options?: {
    todayIst?: string;
    tenantStatus?: 'active' | 'archived' | null;
    tenantHasActiveStay?: boolean;
    selectedBedOption?: AvailableBedOption | null;
    bedChecked?: boolean;
  }
): StayValidationResult<ValidatedAllocationValues> {
  const fieldErrors: Partial<Record<StayFormFieldErrorKey, string>> = {};

  const tenantId = typeof input.tenantId === 'string' ? input.tenantId.trim() : '';
  if (!tenantId) {
    fieldErrors.tenantId = 'Select an active resident to allocate.';
  } else if (!isValidUuid(tenantId)) {
    fieldErrors.tenantId = 'Selected resident identifier is invalid.';
  } else if (options?.tenantStatus === 'archived') {
    fieldErrors.tenantId = 'Archived residents cannot be allocated a bed.';
  } else if (options?.tenantHasActiveStay) {
    fieldErrors.tenantId =
      'This resident already has an active stay. Use Transfer Bed instead.';
  }

  const bedId = typeof input.bedId === 'string' ? input.bedId.trim() : '';
  if (!bedId) {
    fieldErrors.bedId = 'Select an available vacant bed.';
  } else if (!isValidUuid(bedId)) {
    fieldErrors.bedId = 'Selected bed identifier is invalid.';
  } else if (options?.bedChecked && !options.selectedBedOption) {
    fieldErrors.bedId =
      'Selected bed is not available. Choose an active vacant bed in this property.';
  }

  const dateRes = validateStayIsoDate({
    rawDate: input.checkInDate,
    fieldLabel: 'Check-in date',
    todayIst: options?.todayIst,
  });
  if (!dateRes.ok) {
    fieldErrors.checkInDate = dateRes.error;
  }

  const notesRes = normalizeStayNotes(input.notes);
  if (!notesRes.ok) {
    fieldErrors.notes = notesRes.error;
  }

  const firstError =
    fieldErrors.tenantId ??
    fieldErrors.bedId ??
    fieldErrors.checkInDate ??
    fieldErrors.notes;

  if (firstError || !dateRes.ok || !notesRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the allocation details.',
    };
  }

  return {
    isValid: true,
    value: {
      tenantId,
      bedId,
      checkInDate: dateRes.date,
      notes: notesRes.notes,
    },
  };
}

export interface ValidatedTransferValues {
  stayId: string;
  targetBedId: string;
  transferDate: string;
  notes: string | null;
}

export function validateTransferInput(
  input: TransferTenantInput,
  currentStay: Pick<StayRecord, 'id' | 'bedId' | 'checkInDate' | 'status'> | null,
  options?: {
    todayIst?: string;
    selectedBedOption?: AvailableBedOption | null;
    bedChecked?: boolean;
  }
): StayValidationResult<ValidatedTransferValues> {
  const fieldErrors: Partial<Record<StayFormFieldErrorKey, string>> = {};

  const stayId = typeof input.stayId === 'string' ? input.stayId.trim() : '';
  if (!stayId || !isValidUuid(stayId)) {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Stay identifier is invalid.',
    };
  }

  if (!currentStay) {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Active stay could not be found in this property.',
    };
  }

  if (currentStay.status !== 'active') {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Only an active stay can be transferred to another bed.',
    };
  }

  const targetBedId =
    typeof input.targetBedId === 'string' ? input.targetBedId.trim() : '';
  if (!targetBedId) {
    fieldErrors.targetBedId = 'Select a vacant target bed for the transfer.';
  } else if (!isValidUuid(targetBedId)) {
    fieldErrors.targetBedId = 'Selected target bed identifier is invalid.';
  } else if (targetBedId === currentStay.bedId) {
    fieldErrors.targetBedId =
      'Target bed must be different from the current bed.';
  } else if (options?.bedChecked && !options.selectedBedOption) {
    fieldErrors.targetBedId =
      'Selected target bed is occupied, inactive, or unavailable.';
  }

  const dateRes = validateStayIsoDate({
    rawDate: input.transferDate,
    fieldLabel: 'Transfer date',
    todayIst: options?.todayIst,
    minDate: currentStay.checkInDate,
    minDateLabel: `check-in date (${currentStay.checkInDate})`,
  });
  if (!dateRes.ok) {
    fieldErrors.transferDate = dateRes.error;
  }

  const notesRes = normalizeStayNotes(input.notes);
  if (!notesRes.ok) {
    fieldErrors.notes = notesRes.error;
  }

  const firstError =
    fieldErrors.targetBedId ?? fieldErrors.transferDate ?? fieldErrors.notes;

  if (firstError || !dateRes.ok || !notesRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the transfer details.',
    };
  }

  return {
    isValid: true,
    value: {
      stayId,
      targetBedId,
      transferDate: dateRes.date,
      notes: notesRes.notes,
    },
  };
}

export interface ValidatedCheckoutValues {
  stayId: string;
  checkOutDate: string;
  notes?: string | null;
}

export function validateCheckoutInput(
  input: VacateStayInput,
  currentStay: Pick<StayRecord, 'id' | 'checkInDate' | 'status'> | null,
  options?: { todayIst?: string }
): StayValidationResult<ValidatedCheckoutValues> {
  const fieldErrors: Partial<Record<StayFormFieldErrorKey, string>> = {};

  const stayId = typeof input.stayId === 'string' ? input.stayId.trim() : '';
  if (!stayId || !isValidUuid(stayId)) {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Stay identifier is invalid.',
    };
  }

  if (!currentStay || currentStay.status !== 'active') {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Only an active stay can be checked out.',
    };
  }

  const dateRes = validateStayIsoDate({
    rawDate: input.checkOutDate,
    fieldLabel: 'Checkout date',
    todayIst: options?.todayIst,
    minDate: currentStay.checkInDate,
    minDateLabel: `check-in date (${currentStay.checkInDate})`,
  });
  if (!dateRes.ok) {
    fieldErrors.checkOutDate = dateRes.error;
  }

  let normalizedNotes: string | null | undefined;
  if (input.updateNotes) {
    const notesRes = normalizeStayNotes(input.notes);
    if (!notesRes.ok) {
      fieldErrors.notes = notesRes.error;
    } else {
      normalizedNotes = notesRes.notes;
    }
  }

  const firstError = fieldErrors.checkOutDate ?? fieldErrors.notes;
  if (firstError || !dateRes.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review checkout details.',
    };
  }

  return {
    isValid: true,
    value: {
      stayId,
      checkOutDate: dateRes.date,
      ...(input.updateNotes ? { notes: normalizedNotes ?? null } : {}),
    },
  };
}

export interface ValidatedStayNotesValues {
  stayId: string;
  notes: string | null;
}

export function validateActiveStayNotesInput(
  input: UpdateActiveStayNotesInput,
  currentStay: Pick<StayRecord, 'id' | 'status'> | { id: string; status: TenantStayStatus } | null
): StayValidationResult<ValidatedStayNotesValues> {
  const stayId = typeof input.stayId === 'string' ? input.stayId.trim() : '';
  if (!stayId || !isValidUuid(stayId)) {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Stay identifier is invalid.',
    };
  }

  if (!currentStay || currentStay.status !== 'active') {
    return {
      isValid: false,
      fieldErrors: {},
      summaryError: 'Notes can only be edited on an active stay.',
    };
  }

  const notesRes = normalizeStayNotes(input.notes);
  if (!notesRes.ok) {
    return {
      isValid: false,
      fieldErrors: { notes: notesRes.error },
      summaryError: notesRes.error,
    };
  }

  return {
    isValid: true,
    value: {
      stayId,
      notes: notesRes.notes,
    },
  };
}
