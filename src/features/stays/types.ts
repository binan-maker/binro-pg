import type { PostgrestError } from '@supabase/supabase-js';

import type { TenantStayLocation, TenantStayStatus } from '@/features/tenants/types';

export type StayErrorCategory =
  | 'validation'
  | 'bed_occupied'
  | 'tenant_already_active'
  | 'conflict'
  | 'agreement_conflict'
  | 'inactive_target'
  | 'stale_stay'
  | 'concurrency'
  | 'permission'
  | 'relationship'
  | 'not_found'
  | 'auth'
  | 'network'
  | 'config'
  | 'unknown';

export type StayMutationOutcome =
  | 'confirmed'
  | 'reconciled'
  | 'ambiguous'
  | 'failed'
  | 'rejected_in_flight';

export type StayActionResult<T> =
  | {
      ok: true;
      data: T;
      reconciled?: boolean;
    }
  | {
      ok: false;
      error: string;
      category: StayErrorCategory;
      outcome: Exclude<StayMutationOutcome, 'confirmed' | 'reconciled'>;
    };

export interface StayRecord {
  id: string;
  propertyId: string;
  tenantId: string;
  bedId: string;
  previousStayId: string | null;
  checkInDate: string;
  checkOutDate: string | null;
  status: TenantStayStatus;
  notes: string | null;
  createdBy: string;
  closedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StayWithContextRecord {
  stay: StayRecord;
  tenantName: string;
  tenantStatus: 'active' | 'archived';
  location: TenantStayLocation | null;
}

export interface AllocatableTenantOption {
  id: string;
  propertyId: string;
  fullName: string;
  phoneE164: string | null;
  status: 'active';
}

export interface AvailableBedOption {
  bedId: string;
  bedLabel: string;
  roomId: string;
  roomLabel: string;
  floorId: string;
  floorLabel: string;
  buildingId: string;
  buildingName: string;
  locationLabel: string;
}

export interface StayFinancialPrecheckAgreement {
  id: string;
  status: 'draft' | 'active';
  startDate: string;
  endDate: string | null;
}

export interface StayFinancialPrecheckDeposit {
  id: string;
  status: 'open' | 'settled';
}

export interface StayFinancialPrecheck {
  status: 'ready' | 'unavailable';
  agreements: StayFinancialPrecheckAgreement[];
  deposit: StayFinancialPrecheckDeposit | null;
}

export interface AllocateTenantInput {
  tenantId: string;
  bedId: string;
  checkInDate: string;
  notes?: string | null;
}

export interface TransferTenantInput {
  stayId: string;
  targetBedId: string;
  transferDate: string;
  notes?: string | null;
}

export interface VacateStayInput {
  stayId: string;
  checkOutDate: string;
  notes?: string | null;
  updateNotes?: boolean;
}

export interface UpdateActiveStayNotesInput {
  stayId: string;
  notes?: string | null;
}

export interface StaySnapshot {
  propertyId: string | null;
  isMutating: boolean;
  isReconciling: boolean;
  activeMutationKey: string | null;
  actionError: string | null;
  lastOutcome: StayMutationOutcome | null;
}

export interface StayDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: TenantStayStatus;
  notes: string | null;
  created_by: string;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StayActiveTenantDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string | null;
  status: 'active' | 'archived';
}

export interface StayRentAgreementPrecheckDbRow {
  id: string;
  status: 'draft' | 'active' | 'ended' | 'cancelled';
  start_date: string;
  end_date: string | null;
}

export interface StaySecurityDepositPrecheckDbRow {
  id: string;
  status: 'open' | 'settled';
}

export type StayPostgrestErrorLike =
  | Pick<PostgrestError, 'message' | 'code' | 'details' | 'hint'>
  | {
      message?: string;
      code?: string;
      details?: string | null;
      hint?: string | null;
      status?: number;
    };

export interface StayQueryListResponse<Row> {
  data: Row[] | null;
  error: StayPostgrestErrorLike | null;
}

export interface StayQuerySingleResponse<Row> {
  data: Row | null;
  error: StayPostgrestErrorLike | null;
}

export interface InsertStayDbPayload {
  propertyId: string;
  tenantId: string;
  bedId: string;
  checkInDate: string;
  notes: string | null;
  createdBy: string;
}

export interface TransferStayRpcPayload {
  stayId: string;
  targetBedId: string;
  transferDate: string;
  notes: string | null;
}

export interface VacateStayDbPayload {
  propertyId: string;
  stayId: string;
  checkOutDate: string;
  closedBy: string;
  notes?: string | null;
}

export interface UpdateStayNotesDbPayload {
  propertyId: string;
  stayId: string;
  notes: string | null;
}

export interface StayDbClientLike {
  getStayById(
    propertyId: string,
    stayId: string
  ): Promise<StayQuerySingleResponse<StayDbRow>>;
  listStaysForTenant(
    propertyId: string,
    tenantId: string
  ): Promise<StayQueryListResponse<StayDbRow>>;
  listActiveStaysForProperty(
    propertyId: string
  ): Promise<StayQueryListResponse<StayDbRow>>;
  listActiveTenantsForProperty(
    propertyId: string
  ): Promise<StayQueryListResponse<StayActiveTenantDbRow>>;
  getTenantSummary(
    propertyId: string,
    tenantId: string
  ): Promise<StayQuerySingleResponse<StayActiveTenantDbRow>>;
  insertStay(
    payload: InsertStayDbPayload
  ): Promise<StayQuerySingleResponse<StayDbRow>>;
  transferTenantBed(
    payload: TransferStayRpcPayload
  ): Promise<StayQuerySingleResponse<string>>;
  vacateStay(
    payload: VacateStayDbPayload
  ): Promise<StayQuerySingleResponse<StayDbRow>>;
  updateActiveStayNotes(
    payload: UpdateStayNotesDbPayload
  ): Promise<StayQuerySingleResponse<StayDbRow>>;
  getStayFinancialPrecheck(
    propertyId: string,
    stayId: string
  ): Promise<{
    agreements: StayQueryListResponse<StayRentAgreementPrecheckDbRow>;
    deposit: StayQuerySingleResponse<StaySecurityDepositPrecheckDbRow>;
  }>;
}

export type StayClientResolverResult =
  | {
      ok: true;
      client: StayDbClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };
