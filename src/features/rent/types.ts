import type { RentCycle, UserRole } from '@/types/common';

export type BillingCycle = RentCycle;

export type RentAgreementStatus = 'draft' | 'active' | 'ended' | 'cancelled';

export type RentBillingPeriodStatus = 'calculated' | 'superseded';

export interface RentAgreementTerm {
  id: string;
  propertyId?: string;
  agreementId?: string;
  effectiveFrom: string;
  /** Integer paise (1 INR = 100 paise), strictly > 0 */
  rentAmountPaise: number;
  notes?: string | null;
}

export interface RentAgreement {
  id: string;
  propertyId: string;
  tenantId: string;
  stayId: string;
  agreementNumber: string;
  billingCycle: BillingCycle;
  /** Inclusive YYYY-MM-DD */
  startDate: string;
  /** Exclusive YYYY-MM-DD (matches tenant_stays.check_out_date semantics), null if open */
  endDate: string | null;
  /** 1..31; clamped to last day of shorter months */
  dueDay: number;
  status: RentAgreementStatus;
  notes?: string | null;
  terms: RentAgreementTerm[];
}

export interface RentPeriodSlice {
  termId: string | null;
  effectiveFrom: string;
  sliceStart: string;
  sliceEndExclusive: string;
  days: number;
  rentAmountPaise: number;
  exactNumeratorPaise: bigint;
}

export interface RentPeriodCalculationResult {
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  termSlices: RentPeriodSlice[];
}

export interface RentSchedulePreviewResult {
  agreementId: string;
  billingCycle: BillingCycle;
  throughDateExclusive: string;
  effectiveEndExclusive: string;
  periods: RentPeriodCalculationResult[];
  totalOccupiedDays: number;
  totalAmountPaise: number;
}

export interface CalculateRentPeriodInput {
  billingCycle: BillingCycle;
  agreementStart: string;
  agreementEndExclusive: string | null;
  dueDay: number;
  periodStart: string;
  periodEndExclusive: string;
  terms: RentAgreementTerm[];
}

export interface PreviewAgreementScheduleInput {
  agreement: RentAgreement;
  throughDateExclusive: string;
  stayCheckOutDate?: string | null;
}

export interface RentPermissionSummary {
  role: UserRole;
  canView: boolean;
  canCreateDraft: boolean;
  canEditDraft: boolean;
  canAddTerm: boolean;
  canActivate: boolean;
  canEnd: boolean;
  canCancel: boolean;
}

export type RentCalculationErrorCode =
  | 'INVALID_DATE'
  | 'INVALID_BILLING_CYCLE'
  | 'INVALID_DUE_DAY'
  | 'INVALID_PERIOD_RANGE'
  | 'INVALID_AGREEMENT_RANGE'
  | 'MULTI_MONTH_PERIOD'
  | 'MISSING_TERMS'
  | 'INVALID_TERM_AMOUNT'
  | 'AMBIGUOUS_TERM_DATE'
  | 'UNCOVERED_START_DATE'
  | 'TERM_OUT_OF_BOUNDS'
  | 'INVALID_NUMBER_PRECISION'
  | 'PERMISSION_DENIED'
  | 'IMMUTABLE_AGREEMENT'
  | 'INVALID_TRANSITION'
  | 'STAY_CONFLICT';

export class RentCalculationError extends Error {
  readonly code: RentCalculationErrorCode;

  constructor(code: RentCalculationErrorCode, message: string) {
    super(message);
    this.name = 'RentCalculationError';
    this.code = code;
  }
}
