import { parseRupeesToPaise } from '@/features/financial';
import { compareIsoDates, isValidIsoDate } from '@/features/rent/dates';
import type { BillingCycle } from '@/features/rent/types';

import type {
  AddAgreementTermInput,
  AgreementBundle,
  AgreementStayValidationContext,
  CreateAgreementInput,
  EndAgreementInput,
  GenerateBillingPeriodsInput,
  PersistedRentAgreement,
  PersistedRentAgreementTerm,
  UpdateDraftAgreementInput,
  UpdateDraftTermInput,
} from './types';

export const AGREEMENT_NUMBER_MAX_LENGTH = 40;
export const AGREEMENT_NOTES_MAX_LENGTH = 1000;
export const AGREEMENT_TERM_NOTES_MAX_LENGTH = 500;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ValidationOutcome<T, Field extends string = string> =
  | { isValid: true; value: T; fieldErrors: Partial<Record<Field, string>> }
  | {
      isValid: false;
      fieldErrors: Partial<Record<Field, string>>;
      summaryError: string;
    };

export function isValidUuid(value: string): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function normalizeOptionalAgreementNumber(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeOptionalNotes(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseDueDay(
  raw: string,
  billingCycle: BillingCycle
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return billingCycle === 'daily'
      ? { ok: true, value: 1 }
      : { ok: false, error: 'Due day is required for monthly billing.' };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: 'Due day must be a whole number between 1 and 31.',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) {
    return {
      ok: false,
      error: 'Due day must be between 1 and 31.',
    };
  }

  return { ok: true, value: parsed };
}

export function validateCreateAgreementInput(
  input: CreateAgreementInput,
  context: {
    stay: AgreementStayValidationContext | null;
    existingStayAgreements?: readonly PersistedRentAgreement[];
  }
): ValidationOutcome<
  {
    stayId: string;
    billingCycle: BillingCycle;
    startDate: string;
    endDate: string | null;
    dueDay: number;
    rentAmountPaise: number;
    agreementNumber: string | null;
    activate: boolean;
    generatePeriodsThroughDate: string | null;
    notes: string | null;
    termNotes: string | null;
  },
  | 'stayId'
  | 'billingCycle'
  | 'startDate'
  | 'endDate'
  | 'dueDay'
  | 'rentRupeesInput'
  | 'agreementNumber'
  | 'generatePeriodsThroughDate'
  | 'notes'
  | 'termNotes'
> {
  const fieldErrors: Partial<
    Record<
      | 'stayId'
      | 'billingCycle'
      | 'startDate'
      | 'endDate'
      | 'dueDay'
      | 'rentRupeesInput'
      | 'agreementNumber'
      | 'generatePeriodsThroughDate'
      | 'notes'
      | 'termNotes',
      string
    >
  > = {};

  if (!isValidUuid(input.stayId)) {
    fieldErrors.stayId = 'A valid stay record is required.';
  } else if (!context.stay) {
    fieldErrors.stayId = 'Target stay could not be verified.';
  } else if (context.stay.status !== 'active') {
    fieldErrors.stayId =
      'Rent agreements can only be created or activated for an active stay.';
  }

  if (input.billingCycle !== 'monthly' && input.billingCycle !== 'daily') {
    fieldErrors.billingCycle = 'Select either Monthly or Daily billing.';
  }

  const normalizedNumber = normalizeOptionalAgreementNumber(input.agreementNumber);
  if (
    normalizedNumber !== null &&
    normalizedNumber.length > AGREEMENT_NUMBER_MAX_LENGTH
  ) {
    fieldErrors.agreementNumber = `Agreement number cannot exceed ${AGREEMENT_NUMBER_MAX_LENGTH} characters.`;
  }

  const startDate = input.startDate.trim();
  if (!startDate || !isValidIsoDate(startDate)) {
    fieldErrors.startDate = 'Start date must be a valid YYYY-MM-DD date.';
  } else if (
    context.stay &&
    compareIsoDates(startDate, context.stay.checkInDate) < 0
  ) {
    fieldErrors.startDate = `Agreement start date cannot precede stay check-in date (${context.stay.checkInDate}).`;
  } else if (
    context.stay?.checkOutDate &&
    compareIsoDates(startDate, context.stay.checkOutDate) > 0
  ) {
    fieldErrors.startDate =
      'Agreement start date cannot exceed the stay checkout date.';
  }

  const rawEndDate = input.endDate?.trim() ?? '';
  const endDate = rawEndDate.length > 0 ? rawEndDate : null;
  if (endDate !== null) {
    if (!isValidIsoDate(endDate)) {
      fieldErrors.endDate = 'End date must be a valid YYYY-MM-DD date.';
    } else if (
      isValidIsoDate(startDate) &&
      compareIsoDates(endDate, startDate) < 0
    ) {
      fieldErrors.endDate = 'End date cannot precede agreement start date.';
    } else if (
      context.stay?.checkOutDate &&
      compareIsoDates(endDate, context.stay.checkOutDate) > 0
    ) {
      fieldErrors.endDate =
        'Agreement end date cannot exceed stay checkout date.';
    }
  }

  const dueDayParsed = parseDueDay(input.dueDay, input.billingCycle);
  if (!dueDayParsed.ok) {
    fieldErrors.dueDay = dueDayParsed.error;
  }

  const rentParsed = parseRupeesToPaise(input.rentRupeesInput, {
    allowZero: false,
    fieldLabel: 'Initial rent amount',
  });
  if (!rentParsed.ok) {
    fieldErrors.rentRupeesInput = rentParsed.error;
  }

  const normalizedNotes = normalizeOptionalNotes(input.notes);
  if (
    normalizedNotes !== null &&
    normalizedNotes.length > AGREEMENT_NOTES_MAX_LENGTH
  ) {
    fieldErrors.notes = `Agreement notes must be ${AGREEMENT_NOTES_MAX_LENGTH} characters or less.`;
  }

  const normalizedTermNotes = normalizeOptionalNotes(input.termNotes);
  if (
    normalizedTermNotes !== null &&
    normalizedTermNotes.length > AGREEMENT_TERM_NOTES_MAX_LENGTH
  ) {
    fieldErrors.termNotes = `Term notes must be ${AGREEMENT_TERM_NOTES_MAX_LENGTH} characters or less.`;
  }

  const rawThrough = input.generatePeriodsThroughDate?.trim() ?? '';
  const generateThrough =
    input.activate && rawThrough.length > 0 ? rawThrough : null;
  if (generateThrough !== null && !isValidIsoDate(generateThrough)) {
    fieldErrors.generatePeriodsThroughDate =
      'Generate through date must be a valid YYYY-MM-DD date.';
  }

  // Prevent creating a second draft/active agreement on a stay that already has one.
  if (context.existingStayAgreements && !fieldErrors.stayId) {
    const conflicting = context.existingStayAgreements.find(
      (a) => a.status === 'draft' || a.status === 'active'
    );
    if (conflicting) {
      fieldErrors.stayId =
        conflicting.status === 'active'
          ? 'This stay already has an active rent agreement.'
          : 'This stay already has a draft rent agreement. Edit, activate, or cancel that draft first.';
    }
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !dueDayParsed.ok || !rentParsed.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError:
        firstError ?? 'Please review the agreement fields and try again.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      stayId: input.stayId.trim(),
      billingCycle: input.billingCycle,
      startDate,
      endDate,
      dueDay: dueDayParsed.value,
      rentAmountPaise: rentParsed.paise,
      agreementNumber: normalizedNumber,
      activate: Boolean(input.activate),
      generatePeriodsThroughDate: generateThrough,
      notes: normalizedNotes,
      termNotes: normalizedTermNotes,
    },
  };
}

export function validateUpdateDraftAgreementInput(
  input: UpdateDraftAgreementInput,
  currentAgreement: PersistedRentAgreement | null,
  currentTerms: readonly PersistedRentAgreementTerm[],
  stay: AgreementStayValidationContext | null
): ValidationOutcome<
  {
    agreementId: string;
    agreementNumber: string | null;
    billingCycle: BillingCycle;
    startDate: string;
    endDate: string | null;
    dueDay: number;
    notes: string | null;
  },
  | 'agreementId'
  | 'agreementNumber'
  | 'billingCycle'
  | 'startDate'
  | 'endDate'
  | 'dueDay'
  | 'notes'
> {
  const fieldErrors: Partial<
    Record<
      | 'agreementId'
      | 'agreementNumber'
      | 'billingCycle'
      | 'startDate'
      | 'endDate'
      | 'dueDay'
      | 'notes',
      string
    >
  > = {};

  if (!isValidUuid(input.agreementId) || !currentAgreement) {
    fieldErrors.agreementId = 'Draft agreement could not be verified.';
  } else if (currentAgreement.status !== 'draft') {
    fieldErrors.agreementId =
      'Only draft agreements can have their schedule settings edited.';
  }

  if (input.billingCycle !== 'monthly' && input.billingCycle !== 'daily') {
    fieldErrors.billingCycle = 'Select either Monthly or Daily billing.';
  }

  const normalizedNumber = normalizeOptionalAgreementNumber(input.agreementNumber);
  if (
    normalizedNumber !== null &&
    normalizedNumber.length > AGREEMENT_NUMBER_MAX_LENGTH
  ) {
    fieldErrors.agreementNumber = `Agreement number cannot exceed ${AGREEMENT_NUMBER_MAX_LENGTH} characters.`;
  }

  const startDate = input.startDate.trim();
  if (!startDate || !isValidIsoDate(startDate)) {
    fieldErrors.startDate = 'Start date must be a valid YYYY-MM-DD date.';
  } else {
    if (stay && compareIsoDates(startDate, stay.checkInDate) < 0) {
      fieldErrors.startDate = `Start date cannot precede stay check-in date (${stay.checkInDate}).`;
    }
    if (stay?.checkOutDate && compareIsoDates(startDate, stay.checkOutDate) > 0) {
      fieldErrors.startDate =
        'Start date cannot exceed the stay checkout date.';
    }
    if (
      currentAgreement &&
      startDate !== currentAgreement.startDate &&
      currentTerms.some((t) => compareIsoDates(t.effectiveFrom, startDate) < 0)
    ) {
      fieldErrors.startDate =
        'Cannot move draft start date after an existing rent term effective date. Update that term first.';
    }
  }

  const rawEnd = input.endDate?.trim() ?? '';
  const endDate = rawEnd.length > 0 ? rawEnd : null;
  if (endDate !== null) {
    if (!isValidIsoDate(endDate)) {
      fieldErrors.endDate = 'End date must be a valid YYYY-MM-DD date.';
    } else if (
      isValidIsoDate(startDate) &&
      compareIsoDates(endDate, startDate) < 0
    ) {
      fieldErrors.endDate = 'End date cannot precede agreement start date.';
    } else if (
      stay?.checkOutDate &&
      compareIsoDates(endDate, stay.checkOutDate) > 0
    ) {
      fieldErrors.endDate = 'End date cannot exceed stay checkout date.';
    } else if (
      currentTerms.some((t) => compareIsoDates(t.effectiveFrom, endDate) > 0)
    ) {
      fieldErrors.endDate =
        'End date cannot be earlier than an existing rent term effective date.';
    }
  }

  const dueDayParsed = parseDueDay(input.dueDay, input.billingCycle);
  if (!dueDayParsed.ok) {
    fieldErrors.dueDay = dueDayParsed.error;
  }

  const normalizedNotes = normalizeOptionalNotes(input.notes);
  if (
    normalizedNotes !== null &&
    normalizedNotes.length > AGREEMENT_NOTES_MAX_LENGTH
  ) {
    fieldErrors.notes = `Agreement notes must be ${AGREEMENT_NOTES_MAX_LENGTH} characters or less.`;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !dueDayParsed.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please review the draft agreement fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      agreementId: input.agreementId.trim(),
      agreementNumber: normalizedNumber,
      billingCycle: input.billingCycle,
      startDate,
      endDate,
      dueDay: dueDayParsed.value,
      notes: normalizedNotes,
    },
  };
}

export function validateActivateDraftPreconditions(
  bundle: AgreementBundle | null,
  stay: AgreementStayValidationContext | null
): { ok: true } | { ok: false; error: string } {
  if (!bundle) {
    return { ok: false, error: 'Rent agreement details could not be verified.' };
  }
  if (bundle.agreement.status !== 'draft') {
    return {
      ok: false,
      error: 'Only draft rent agreements can be activated.',
    };
  }
  if (!stay || stay.status !== 'active') {
    return {
      ok: false,
      error:
        'Cannot activate a rent agreement because the linked tenant stay is no longer active.',
    };
  }
  const hasInitialTerm = bundle.terms.some(
    (t) => t.effectiveFrom === bundle.agreement.startDate
  );
  if (!hasInitialTerm) {
    return {
      ok: false,
      error:
        'An initial rent term covering the agreement start date is required before activation.',
    };
  }
  return { ok: true };
}

export function validateCancelDraftPreconditions(
  agreement: PersistedRentAgreement | null
): { ok: true } | { ok: false; error: string } {
  if (!agreement) {
    return { ok: false, error: 'Rent agreement details could not be verified.' };
  }
  if (agreement.status !== 'draft') {
    return {
      ok: false,
      error: 'Only draft rent agreements can be cancelled.',
    };
  }
  return { ok: true };
}

export function validateEndAgreementInput(
  input: EndAgreementInput,
  agreement: PersistedRentAgreement | null,
  stay: AgreementStayValidationContext | null
): ValidationOutcome<
  {
    agreementId: string;
    endDate: string;
    generatePeriodsThroughDate: string | null;
  },
  'agreementId' | 'endDate' | 'generatePeriodsThroughDate'
> {
  const fieldErrors: Partial<
    Record<'agreementId' | 'endDate' | 'generatePeriodsThroughDate', string>
  > = {};

  if (!isValidUuid(input.agreementId) || !agreement) {
    fieldErrors.agreementId = 'Active agreement could not be verified.';
  } else if (agreement.status !== 'active') {
    fieldErrors.agreementId = 'Only active rent agreements can be ended.';
  }

  const endDate = input.endDate.trim();
  if (!endDate || !isValidIsoDate(endDate)) {
    fieldErrors.endDate = 'End date must be a valid YYYY-MM-DD date.';
  } else if (agreement && compareIsoDates(endDate, agreement.startDate) < 0) {
    fieldErrors.endDate = `End date cannot precede agreement start date (${agreement.startDate}).`;
  } else if (
    stay?.checkOutDate &&
    compareIsoDates(endDate, stay.checkOutDate) > 0
  ) {
    fieldErrors.endDate = `End date cannot exceed stay checkout date (${stay.checkOutDate}).`;
  }

  const rawThrough = input.generatePeriodsThroughDate?.trim() ?? '';
  const generateThrough = rawThrough.length > 0 ? rawThrough : null;
  if (generateThrough !== null && !isValidIsoDate(generateThrough)) {
    fieldErrors.generatePeriodsThroughDate =
      'Period sync date must be a valid YYYY-MM-DD date.';
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError,
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      agreementId: input.agreementId.trim(),
      endDate,
      generatePeriodsThroughDate: generateThrough,
    },
  };
}

export function validateAddAgreementTermInput(
  input: AddAgreementTermInput,
  agreement: PersistedRentAgreement | null,
  existingTerms: readonly PersistedRentAgreementTerm[]
): ValidationOutcome<
  {
    agreementId: string;
    effectiveFrom: string;
    rentAmountPaise: number;
    notes: string | null;
  },
  'agreementId' | 'effectiveFrom' | 'rentRupeesInput' | 'notes'
> {
  const fieldErrors: Partial<
    Record<'agreementId' | 'effectiveFrom' | 'rentRupeesInput' | 'notes', string>
  > = {};

  if (!isValidUuid(input.agreementId) || !agreement) {
    fieldErrors.agreementId = 'Target rent agreement could not be verified.';
  } else if (agreement.status !== 'draft' && agreement.status !== 'active') {
    fieldErrors.agreementId =
      'Cannot add rent terms to an ended or cancelled agreement.';
  }

  const effectiveFrom = input.effectiveFrom.trim();
  if (!effectiveFrom || !isValidIsoDate(effectiveFrom)) {
    fieldErrors.effectiveFrom =
      'Effective date must be a valid YYYY-MM-DD calendar date.';
  } else if (agreement) {
    if (compareIsoDates(effectiveFrom, agreement.startDate) < 0) {
      fieldErrors.effectiveFrom = `Effective date cannot precede agreement start date (${agreement.startDate}).`;
    } else if (
      agreement.endDate !== null &&
      compareIsoDates(effectiveFrom, agreement.endDate) > 0
    ) {
      fieldErrors.effectiveFrom = `Effective date cannot exceed agreement end date (${agreement.endDate}).`;
    } else if (existingTerms.some((t) => t.effectiveFrom === effectiveFrom)) {
      fieldErrors.effectiveFrom =
        'A rent term already exists for this effective date. Choose another date.';
    }
  }

  const rentParsed = parseRupeesToPaise(input.rentRupeesInput, {
    allowZero: false,
    fieldLabel: 'Rent amount',
  });
  if (!rentParsed.ok) {
    fieldErrors.rentRupeesInput = rentParsed.error;
  }

  const normalizedNotes = normalizeOptionalNotes(input.notes);
  if (
    normalizedNotes !== null &&
    normalizedNotes.length > AGREEMENT_TERM_NOTES_MAX_LENGTH
  ) {
    fieldErrors.notes = `Term notes must be ${AGREEMENT_TERM_NOTES_MAX_LENGTH} characters or less.`;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !rentParsed.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please verify the rent term fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      agreementId: input.agreementId.trim(),
      effectiveFrom,
      rentAmountPaise: rentParsed.paise,
      notes: normalizedNotes,
    },
  };
}

export function validateUpdateDraftTermInput(
  input: UpdateDraftTermInput,
  agreement: PersistedRentAgreement | null,
  existingTerms: readonly PersistedRentAgreementTerm[]
): ValidationOutcome<
  {
    agreementId: string;
    termId: string;
    effectiveFrom: string;
    rentAmountPaise: number;
    notes: string | null;
  },
  'agreementId' | 'termId' | 'effectiveFrom' | 'rentRupeesInput' | 'notes'
> {
  const fieldErrors: Partial<
    Record<
      'agreementId' | 'termId' | 'effectiveFrom' | 'rentRupeesInput' | 'notes',
      string
    >
  > = {};

  if (!isValidUuid(input.agreementId) || !agreement) {
    fieldErrors.agreementId = 'Draft rent agreement could not be verified.';
  } else if (agreement.status !== 'draft') {
    fieldErrors.agreementId =
      'Existing rent terms are locked once an agreement is active. Add a new versioned rent term instead.';
  }

  if (!isValidUuid(input.termId)) {
    fieldErrors.termId = 'Rent term identifier is invalid.';
  }

  const targetTerm = existingTerms.find((t) => t.id === input.termId.trim());
  const effectiveFrom = input.effectiveFrom.trim();
  if (!effectiveFrom || !isValidIsoDate(effectiveFrom)) {
    fieldErrors.effectiveFrom =
      'Effective date must be a valid YYYY-MM-DD calendar date.';
  } else if (agreement) {
    if (compareIsoDates(effectiveFrom, agreement.startDate) < 0) {
      fieldErrors.effectiveFrom = `Effective date cannot precede agreement start date (${agreement.startDate}).`;
    } else if (
      agreement.endDate !== null &&
      compareIsoDates(effectiveFrom, agreement.endDate) > 0
    ) {
      fieldErrors.effectiveFrom = `Effective date cannot exceed agreement end date (${agreement.endDate}).`;
    } else if (
      existingTerms.some(
        (t) => t.id !== input.termId.trim() && t.effectiveFrom === effectiveFrom
      )
    ) {
      fieldErrors.effectiveFrom =
        'Another rent term on this draft already uses that effective date.';
    } else if (
      targetTerm &&
      targetTerm.effectiveFrom === agreement.startDate &&
      effectiveFrom !== agreement.startDate &&
      !existingTerms.some(
        (t) => t.id !== targetTerm.id && t.effectiveFrom === agreement.startDate
      )
    ) {
      fieldErrors.effectiveFrom =
        'At least one rent term must remain effective from the agreement start date.';
    }
  }

  const rentParsed = parseRupeesToPaise(input.rentRupeesInput, {
    allowZero: false,
    fieldLabel: 'Rent amount',
  });
  if (!rentParsed.ok) {
    fieldErrors.rentRupeesInput = rentParsed.error;
  }

  const normalizedNotes = normalizeOptionalNotes(input.notes);
  if (
    normalizedNotes !== null &&
    normalizedNotes.length > AGREEMENT_TERM_NOTES_MAX_LENGTH
  ) {
    fieldErrors.notes = `Term notes must be ${AGREEMENT_TERM_NOTES_MAX_LENGTH} characters or less.`;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError || !rentParsed.ok) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError ?? 'Please verify the draft rent term fields.',
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      agreementId: input.agreementId.trim(),
      termId: input.termId.trim(),
      effectiveFrom,
      rentAmountPaise: rentParsed.paise,
      notes: normalizedNotes,
    },
  };
}

export function validateGenerateBillingPeriodsInput(
  input: GenerateBillingPeriodsInput,
  agreement: PersistedRentAgreement | null
): ValidationOutcome<
  {
    agreementId: string;
    throughDateExclusive: string;
  },
  'agreementId' | 'throughDateExclusive'
> {
  const fieldErrors: Partial<
    Record<'agreementId' | 'throughDateExclusive', string>
  > = {};

  if (!isValidUuid(input.agreementId) || !agreement) {
    fieldErrors.agreementId = 'Rent agreement could not be verified.';
  } else if (agreement.status !== 'active' && agreement.status !== 'ended') {
    fieldErrors.agreementId =
      'Billing periods can only be generated for active or ended agreements.';
  }

  const throughDate = input.throughDateExclusive.trim();
  if (!throughDate || !isValidIsoDate(throughDate)) {
    fieldErrors.throughDateExclusive =
      'Through date (exclusive) must be a valid YYYY-MM-DD date.';
  } else if (agreement && compareIsoDates(throughDate, agreement.startDate) <= 0) {
    fieldErrors.throughDateExclusive = `Through date (exclusive) must be after the agreement start date (${agreement.startDate}).`;
  }

  const firstError = Object.values(fieldErrors).find(Boolean);
  if (firstError) {
    return {
      isValid: false,
      fieldErrors,
      summaryError: firstError,
    };
  }

  return {
    isValid: true,
    fieldErrors: {},
    value: {
      agreementId: input.agreementId.trim(),
      throughDateExclusive: throughDate,
    },
  };
}
