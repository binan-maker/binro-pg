import type { BillingCycle, RentAgreementTerm } from '@/features/rent/types';

export type FinancialErrorCategory =
  | 'validation'
  | 'permission'
  | 'conflict'
  | 'duplicate_number'
  | 'duplicate_active_agreement'
  | 'duplicate_term_date'
  | 'immutable'
  | 'stay_conflict'
  | 'stale_record'
  | 'concurrency'
  | 'relationship'
  | 'not_found'
  | 'reference_required'
  | 'inactive_method'
  | 'over_allocation'
  | 'idempotency_conflict'
  | 'active_allocations_exist'
  | 'already_superseded'
  | 'auth'
  | 'network'
  | 'config'
  | 'unknown';

export type FinancialOperationKind =
  | 'load'
  | 'preview'
  | 'create_agreement'
  | 'update_draft_agreement'
  | 'activate_agreement'
  | 'cancel_agreement'
  | 'end_agreement'
  | 'add_term'
  | 'update_draft_term'
  | 'generate_periods'
  | 'load_payment_methods'
  | 'load_audit_logs'
  | 'record_payment'
  | 'allocate_payment'
  | 'reverse_allocation'
  | 'reverse_payment'
  | 'replace_payment';

export interface ClassifiedFinancialError {
  category: FinancialErrorCategory;
  message: string;
  isAmbiguousNetwork: boolean;
}

export type PaiseParseResult =
  | { ok: true; paise: number }
  | { ok: false; error: string };

export interface PaiseParseOptions {
  allowZero?: boolean;
  fieldLabel?: string;
}

export interface BillingPeriodAllocationLike {
  billingPeriodId: string;
  amountPaise: number;
  status: 'active' | 'reversed';
}

export interface TermSliceRecord {
  termId: string | null;
  effectiveFrom: string;
  sliceStart: string;
  sliceEndExclusive: string;
  days: number;
  rentAmountPaise: number;
  exactNumeratorPaise: number;
}

export interface AggregatableBillingPeriod {
  id: string;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  termSlices: readonly TermSliceRecord[];
  status: 'calculated' | 'superseded';
}

export interface ScheduleComparisonTargetRow {
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  termSlices: readonly TermSliceRecord[];
}

export interface PeriodAllocationSummary {
  periodId: string;
  calculatedAmountPaise: number;
  hasAllocationData: boolean;
  allocatedPaise: number | null;
  remainingDuePaise: number | null;
}

export interface AgreementBillingSummary {
  calculatedPeriodCount: number;
  supersededPeriodCount: number;
  totalCalculatedPaise: number;
  totalOccupiedDays: number;
  coveredStartDate: string | null;
  coveredEndExclusive: string | null;
  hasAllocationData: boolean;
  totalAllocatedPaise: number | null;
  totalRemainingDuePaise: number | null;
}

export interface ScheduleComparisonResult {
  matches: boolean;
  previewCount: number;
  persistedCalculatedCount: number;
  missingPeriodStarts: string[];
  mismatchedPeriodStarts: string[];
  extraPersistedStarts: string[];
}

export type FinancialSchedulePreviewTerm = RentAgreementTerm;

export interface PaymentLikeForSummary {
  id: string;
  propertyId?: string;
  stayId?: string;
  amountPaise: number;
  status: 'posted' | 'reversed';
}

export interface PaymentScopedAllocationLike extends BillingPeriodAllocationLike {
  id?: string;
  paymentId: string;
  propertyId?: string;
  stayId?: string;
}

export interface PaymentAllocationSummary {
  paymentId: string;
  amountPaise: number;
  status: 'posted' | 'reversed';
  activeAllocatedPaise: number;
  unallocatedPaise: number;
  reversedAllocationTotalPaise: number;
  activeAllocationCount: number;
  reversedAllocationCount: number;
  isFullyAllocated: boolean;
  hasUnallocatedAdvance: boolean;
}

export interface FifoAllocationPeriodInput {
  id: string;
  propertyId?: string;
  stayId?: string;
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  calculatedAmountPaise: number;
  status: 'calculated' | 'superseded';
}

export interface FifoAllocationPlanItem {
  billingPeriodId: string;
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  calculatedAmountPaise: number;
  remainingBeforePaise: number;
  suggestedAmountPaise: number;
  remainingAfterPaise: number;
  isSuggested: true;
}

export interface FifoAllocationPlan {
  requestedAvailablePaise: number;
  items: FifoAllocationPlanItem[];
  totalSuggestedPaise: number;
  leftoverAdvancePaise: number;
}

export interface StayFinancialSummary {
  stayId: string;
  propertyId: string;
  calculatedPeriodCount: number;
  calculatedRentTotalPaise: number;
  activeAllocatedToCalculatedPeriodsPaise: number;
  calculatedRentOutstandingPaise: number;
  postedPaymentCount: number;
  postedPaymentTotalPaise: number;
  activeAllocatedFromPostedPaymentsPaise: number;
  unallocatedAdvancePaise: number;
  reversedPaymentCount: number;
  reversedPaymentTotalPaise: number;
  periodSummaries: PeriodAllocationSummary[];
}
