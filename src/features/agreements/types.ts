import type {
  AgreementBillingSummary,
  FinancialErrorCategory,
  TermSliceRecord,
} from '@/features/financial';
import type {
  BillingCycle,
  RentAgreementStatus,
  RentBillingPeriodStatus,
} from '@/features/rent/types';
import type { TenantStayStatus } from '@/features/tenants/types';
import type {
  Json,
  PreviewAgreementRentScheduleRow,
  TableRow,
} from '@/lib/supabase/types';

export type AgreementMutationOutcome =
  | 'confirmed'
  | 'reconciled'
  | 'ambiguous'
  | 'failed'
  | 'rejected_in_flight';

export type AgreementActionResult<T> =
  | {
      ok: true;
      data: T;
      reconciled?: boolean;
    }
  | {
      ok: false;
      error: string;
      category: FinancialErrorCategory;
      outcome: Exclude<AgreementMutationOutcome, 'confirmed' | 'reconciled'>;
    };

export type RentAgreementDbRow = TableRow<'rent_agreements'>;
export type RentAgreementTermDbRow = TableRow<'rent_agreement_terms'>;
export type RentBillingPeriodDbRow = TableRow<'rent_billing_periods'>;
export type PreviewScheduleRpcRow = PreviewAgreementRentScheduleRow;

export interface AgreementStayContextDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: TenantStayStatus;
}

export interface AgreementTenantSummaryDbRow {
  id: string;
  property_id: string;
  full_name: string;
  status: 'active' | 'archived';
}

export interface PersistedRentAgreementTerm {
  id: string;
  propertyId: string;
  agreementId: string;
  effectiveFrom: string;
  rentAmountPaise: number;
  notes: string | null;
  createdBy: string;
  createdAt: string;
}

export interface PersistedBillingPeriod {
  id: string;
  propertyId: string;
  agreementId: string;
  stayId: string;
  tenantId: string;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  termSlices: TermSliceRecord[];
  status: RentBillingPeriodStatus;
  createdBy: string;
  createdAt: string;
}

export interface PersistedRentAgreement {
  id: string;
  propertyId: string;
  tenantId: string;
  stayId: string;
  agreementNumber: string | null;
  billingCycle: BillingCycle;
  startDate: string;
  endDate: string | null;
  dueDay: number;
  status: RentAgreementStatus;
  notes: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseSchedulePreviewRow {
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  termSlices: TermSliceRecord[];
}

export interface AgreementBundle {
  agreement: PersistedRentAgreement;
  terms: PersistedRentAgreementTerm[];
  billingPeriods: PersistedBillingPeriod[];
  billingSummary: AgreementBillingSummary;
}

export interface TenantAgreementsState {
  tenantId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  loadError: string | null;
  bundles: AgreementBundle[];
}

export interface PropertyAgreementSummary extends AgreementBundle {
  tenantName: string;
  tenantStatus: 'active' | 'archived';
  stayStatus: TenantStayStatus | null;
  stayCheckInDate: string | null;
  stayCheckOutDate: string | null;
  needsPeriodGeneration: boolean;
}

export interface ActiveStayWithoutAgreementSummary {
  stayId: string;
  tenantId: string;
  tenantName: string;
  checkInDate: string;
  previousStayId: string | null;
}

export interface PropertyBillingHubState {
  propertyId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  loadError: string | null;
  agreements: PropertyAgreementSummary[];
  activeStaysWithoutAgreement: ActiveStayWithoutAgreementSummary[];
  totalCalculatedPaise: number;
  activeAgreementCount: number;
  draftAgreementCount: number;
  endedAgreementCount: number;
  hasMoreAgreements: boolean;
}

export interface AgreementMutationSnapshot {
  propertyId: string | null;
  isMutating: boolean;
  isReconciling: boolean;
  activeMutationKey: string | null;
  actionError: string | null;
  lastOutcome: AgreementMutationOutcome | null;
}

export interface CreateAgreementInput {
  stayId: string;
  billingCycle: BillingCycle;
  startDate: string;
  endDate?: string | null;
  dueDay: string;
  rentRupeesInput: string;
  agreementNumber?: string | null;
  activate: boolean;
  generatePeriodsThroughDate?: string | null;
  notes?: string | null;
  termNotes?: string | null;
}

export interface UpdateDraftAgreementInput {
  agreementId: string;
  agreementNumber?: string | null;
  billingCycle: BillingCycle;
  startDate: string;
  endDate?: string | null;
  dueDay: string;
  notes?: string | null;
}

export interface UpdateDraftTermInput {
  agreementId: string;
  termId: string;
  effectiveFrom: string;
  rentRupeesInput: string;
  notes?: string | null;
}

export interface AddAgreementTermInput {
  agreementId: string;
  effectiveFrom: string;
  rentRupeesInput: string;
  notes?: string | null;
}

export interface EndAgreementInput {
  agreementId: string;
  endDate: string;
  generatePeriodsThroughDate?: string | null;
}

export interface GenerateBillingPeriodsInput {
  agreementId: string;
  throughDateExclusive: string;
}

export interface AgreementStayValidationContext {
  id: string;
  propertyId: string;
  tenantId: string;
  status: TenantStayStatus;
  checkInDate: string;
  checkOutDate: string | null;
}

export interface AgreementPostgrestErrorLike {
  name?: string;
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface AgreementQueryListResponse<Row> {
  data: Row[] | null;
  error: AgreementPostgrestErrorLike | null;
}

export interface AgreementQuerySingleResponse<Row> {
  data: Row | null;
  error: AgreementPostgrestErrorLike | null;
}

export interface CreateAgreementRpcPayload {
  propertyId: string;
  stayId: string;
  billingCycle: BillingCycle;
  startDate: string;
  rentAmountPaise: number;
  dueDay: number;
  endDate: string | null;
  agreementNumber: string | null;
  activate: boolean;
  notes: string | null;
  termNotes: string | null;
}

export interface UpdateDraftAgreementDbPatch {
  agreement_number?: string | null;
  billing_cycle?: BillingCycle;
  start_date?: string;
  end_date?: string | null;
  due_day?: number;
  notes?: string | null;
}

export interface UpdateDraftTermDbPatch {
  effective_from?: string;
  rent_amount_paise?: number;
  notes?: string | null;
}

export interface InsertAgreementTermDbPayload {
  propertyId: string;
  agreementId: string;
  effectiveFrom: string;
  rentAmountPaise: number;
  notes: string | null;
  createdBy: string;
}

export interface AgreementDbClientLike {
  listAgreementsForTenant(
    propertyId: string,
    tenantId: string,
    limit?: number
  ): Promise<AgreementQueryListResponse<RentAgreementDbRow>>;
  listAgreementsForStay(
    propertyId: string,
    stayId: string
  ): Promise<AgreementQueryListResponse<RentAgreementDbRow>>;
  getAgreementById(
    propertyId: string,
    agreementId: string
  ): Promise<AgreementQuerySingleResponse<RentAgreementDbRow>>;
  listAgreementsForProperty(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<AgreementQueryListResponse<RentAgreementDbRow>>;
  listTermsForAgreementIds(
    propertyId: string,
    agreementIds: readonly string[]
  ): Promise<AgreementQueryListResponse<RentAgreementTermDbRow>>;
  listBillingPeriodsForAgreementIds(
    propertyId: string,
    agreementIds: readonly string[],
    limit?: number
  ): Promise<AgreementQueryListResponse<RentBillingPeriodDbRow>>;
  getStayById(
    propertyId: string,
    stayId: string
  ): Promise<AgreementQuerySingleResponse<AgreementStayContextDbRow>>;
  listStaysForIds(
    propertyId: string,
    stayIds: readonly string[]
  ): Promise<AgreementQueryListResponse<AgreementStayContextDbRow>>;
  listActiveStaysForProperty(
    propertyId: string,
    limit?: number
  ): Promise<AgreementQueryListResponse<AgreementStayContextDbRow>>;
  listTenantsByIds(
    propertyId: string,
    tenantIds: readonly string[]
  ): Promise<AgreementQueryListResponse<AgreementTenantSummaryDbRow>>;
  createRentAgreement(
    payload: CreateAgreementRpcPayload
  ): Promise<AgreementQuerySingleResponse<string>>;
  updateDraftAgreement(
    propertyId: string,
    agreementId: string,
    patch: UpdateDraftAgreementDbPatch
  ): Promise<AgreementQuerySingleResponse<RentAgreementDbRow>>;
  transitionAgreementStatus(
    propertyId: string,
    agreementId: string,
    expectedCurrentStatus: RentAgreementStatus,
    patch: {
      status: RentAgreementStatus;
      end_date?: string | null;
    }
  ): Promise<AgreementQuerySingleResponse<RentAgreementDbRow>>;
  insertAgreementTerm(
    payload: InsertAgreementTermDbPayload
  ): Promise<AgreementQuerySingleResponse<RentAgreementTermDbRow>>;
  updateDraftAgreementTerm(
    propertyId: string,
    agreementId: string,
    termId: string,
    patch: UpdateDraftTermDbPatch
  ): Promise<AgreementQuerySingleResponse<RentAgreementTermDbRow>>;
  previewAgreementRentSchedule(
    agreementId: string,
    throughDateExclusive: string
  ): Promise<AgreementQueryListResponse<PreviewScheduleRpcRow>>;
  generateRentBillingPeriods(
    agreementId: string,
    throughDateExclusive: string
  ): Promise<AgreementQuerySingleResponse<number>>;
}

export type AgreementClientResolverResult =
  | {
      ok: true;
      client: AgreementDbClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type TermSlicesJson = Json;
