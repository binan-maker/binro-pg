import {
  type TermSliceRecord,
  compareSchedulePreviewToPersisted,
  summarizeAgreementBilling,
} from '@/features/financial';
import { compareIsoDates } from '@/features/rent/dates';
import type { Json } from '@/lib/supabase/types';

import type {
  ActiveStayWithoutAgreementSummary,
  AgreementBundle,
  AgreementDbClientLike,
  AgreementStayContextDbRow,
  AgreementTenantSummaryDbRow,
  DatabaseSchedulePreviewRow,
  PersistedBillingPeriod,
  PersistedRentAgreement,
  PersistedRentAgreementTerm,
  PreviewScheduleRpcRow,
  PropertyAgreementSummary,
  RentAgreementDbRow,
  RentAgreementTermDbRow,
  RentBillingPeriodDbRow,
} from './types';

function readJsonString(
  obj: Record<string, Json | undefined>,
  key: string
): string | null {
  const val = obj[key];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

function readJsonSafeNumber(
  obj: Record<string, Json | undefined>,
  key: string
): number | null {
  const val = obj[key];
  if (typeof val === 'number' && Number.isSafeInteger(val)) {
    return val;
  }
  if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
    const big = BigInt(val.trim());
    if (
      big >= BigInt(-Number.MAX_SAFE_INTEGER) &&
      big <= BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      return Number(big);
    }
  }
  return null;
}

export function parseTermSlicesJson(raw: Json): TermSliceRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const slices: TermSliceRecord[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }

    const effectiveFrom = readJsonString(item, 'effective_from');
    const sliceStart = readJsonString(item, 'slice_start');
    const sliceEndExclusive = readJsonString(item, 'slice_end_exclusive');
    const days = readJsonSafeNumber(item, 'days');
    const rentAmountPaise = readJsonSafeNumber(item, 'rent_amount_paise');
    const exactNumeratorPaise = readJsonSafeNumber(
      item,
      'exact_numerator_paise'
    );

    if (
      effectiveFrom === null ||
      sliceStart === null ||
      sliceEndExclusive === null ||
      days === null ||
      rentAmountPaise === null ||
      exactNumeratorPaise === null
    ) {
      continue;
    }

    slices.push({
      termId: readJsonString(item, 'term_id'),
      effectiveFrom,
      sliceStart,
      sliceEndExclusive,
      days,
      rentAmountPaise,
      exactNumeratorPaise,
    });
  }

  return slices;
}

export function mapRentAgreementRecord(
  row: RentAgreementDbRow
): PersistedRentAgreement {
  return {
    id: row.id,
    propertyId: row.property_id,
    tenantId: row.tenant_id,
    stayId: row.stay_id,
    agreementNumber: row.agreement_number,
    billingCycle: row.billing_cycle,
    startDate: row.start_date,
    endDate: row.end_date,
    dueDay: row.due_day,
    status: row.status,
    notes: row.notes,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRentAgreementTermRecord(
  row: RentAgreementTermDbRow
): PersistedRentAgreementTerm {
  return {
    id: row.id,
    propertyId: row.property_id,
    agreementId: row.agreement_id,
    effectiveFrom: row.effective_from,
    rentAmountPaise: row.rent_amount_paise,
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function mapBillingPeriodRecord(
  row: RentBillingPeriodDbRow
): PersistedBillingPeriod {
  return {
    id: row.id,
    propertyId: row.property_id,
    agreementId: row.agreement_id,
    stayId: row.stay_id,
    tenantId: row.tenant_id,
    billingCycle: row.billing_cycle,
    periodStart: row.period_start,
    periodEndExclusive: row.period_end_exclusive,
    dueDate: row.due_date,
    occupiedDays: row.occupied_days,
    denominatorDays: row.denominator_days,
    calculatedAmountPaise: row.calculated_amount_paise,
    termSlices: parseTermSlicesJson(row.term_slices),
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function mapSchedulePreviewRow(
  row: PreviewScheduleRpcRow
): DatabaseSchedulePreviewRow {
  return {
    periodStart: row.period_start,
    periodEndExclusive: row.period_end_exclusive,
    dueDate: row.due_date,
    occupiedDays: row.occupied_days,
    denominatorDays: row.denominator_days,
    calculatedAmountPaise: row.calculated_amount_paise,
    termSlices: parseTermSlicesJson(row.term_slices),
  };
}

const AGREEMENT_STATUS_ORDER: Record<PersistedRentAgreement['status'], number> = {
  active: 0,
  draft: 1,
  ended: 2,
  cancelled: 3,
};

export function sortAgreementsDeterministic(
  agreements: readonly PersistedRentAgreement[]
): PersistedRentAgreement[] {
  return [...agreements].sort((a, b) => {
    const statusDiff =
      AGREEMENT_STATUS_ORDER[a.status] - AGREEMENT_STATUS_ORDER[b.status];
    if (statusDiff !== 0) {
      return statusDiff;
    }
    const startDiff = compareIsoDates(b.startDate, a.startDate);
    if (startDiff !== 0) {
      return startDiff;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function sortTermsChronological(
  terms: readonly PersistedRentAgreementTerm[]
): PersistedRentAgreementTerm[] {
  return [...terms].sort((a, b) =>
    compareIsoDates(a.effectiveFrom, b.effectiveFrom)
  );
}

export function sortBillingPeriodsChronological(
  periods: readonly PersistedBillingPeriod[]
): PersistedBillingPeriod[] {
  return [...periods].sort((a, b) => {
    const startDiff = compareIsoDates(a.periodStart, b.periodStart);
    if (startDiff !== 0) {
      return startDiff;
    }
    if (a.status !== b.status) {
      return a.status === 'calculated' ? -1 : 1;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function assembleAgreementBundles(
  agreementRows: readonly RentAgreementDbRow[],
  termRows: readonly RentAgreementTermDbRow[],
  periodRows: readonly RentBillingPeriodDbRow[],
  propertyId: string
): AgreementBundle[] {
  const termsByAgreement = new Map<string, PersistedRentAgreementTerm[]>();
  for (const row of termRows) {
    if (row.property_id !== propertyId) continue;
    const mapped = mapRentAgreementTermRecord(row);
    const list = termsByAgreement.get(mapped.agreementId) ?? [];
    list.push(mapped);
    termsByAgreement.set(mapped.agreementId, list);
  }

  const periodsByAgreement = new Map<string, PersistedBillingPeriod[]>();
  for (const row of periodRows) {
    if (row.property_id !== propertyId) continue;
    const mapped = mapBillingPeriodRecord(row);
    const list = periodsByAgreement.get(mapped.agreementId) ?? [];
    list.push(mapped);
    periodsByAgreement.set(mapped.agreementId, list);
  }

  const agreements = sortAgreementsDeterministic(
    agreementRows
      .filter((r) => r.property_id === propertyId)
      .map(mapRentAgreementRecord)
  );

  return agreements.map((agreement) => {
    const terms = sortTermsChronological(
      termsByAgreement.get(agreement.id) ?? []
    );
    const billingPeriods = sortBillingPeriodsChronological(
      periodsByAgreement.get(agreement.id) ?? []
    );
    return {
      agreement,
      terms,
      billingPeriods,
      billingSummary: summarizeAgreementBilling(billingPeriods),
    };
  });
}

function throwFirstError(
  responses: readonly { error: unknown | null }[]
): void {
  for (const res of responses) {
    if (res.error) {
      throw res.error;
    }
  }
}

export async function fetchAgreementBundleById(
  client: AgreementDbClientLike,
  propertyId: string,
  agreementId: string
): Promise<AgreementBundle | null> {
  const agrRes = await client.getAgreementById(propertyId, agreementId);
  if (agrRes.error) {
    throw agrRes.error;
  }
  if (!agrRes.data || agrRes.data.property_id !== propertyId) {
    return null;
  }

  const [termsRes, periodsRes] = await Promise.all([
    client.listTermsForAgreementIds(propertyId, [agrRes.data.id]),
    client.listBillingPeriodsForAgreementIds(propertyId, [agrRes.data.id]),
  ]);

  throwFirstError([termsRes, periodsRes]);

  const bundles = assembleAgreementBundles(
    [agrRes.data],
    termsRes.data ?? [],
    periodsRes.data ?? [],
    propertyId
  );

  return bundles[0] ?? null;
}

export async function fetchTenantAgreementBundles(
  client: AgreementDbClientLike,
  propertyId: string,
  tenantId: string
): Promise<AgreementBundle[]> {
  const agrRes = await client.listAgreementsForTenant(propertyId, tenantId);
  if (agrRes.error) {
    throw agrRes.error;
  }

  const agreementRows = (agrRes.data ?? []).filter(
    (r) => r.property_id === propertyId && r.tenant_id === tenantId
  );

  if (agreementRows.length === 0) {
    return [];
  }

  const agreementIds = agreementRows.map((a) => a.id);
  const [termsRes, periodsRes] = await Promise.all([
    client.listTermsForAgreementIds(propertyId, agreementIds),
    client.listBillingPeriodsForAgreementIds(propertyId, agreementIds),
  ]);

  throwFirstError([termsRes, periodsRes]);

  return assembleAgreementBundles(
    agreementRows,
    termsRes.data ?? [],
    periodsRes.data ?? [],
    propertyId
  );
}

export interface PropertyBillingHubData {
  agreements: PropertyAgreementSummary[];
  activeStaysWithoutAgreement: ActiveStayWithoutAgreementSummary[];
  hasMoreAgreements: boolean;
}

export async function fetchPropertyBillingHubData(
  client: AgreementDbClientLike,
  propertyId: string,
  options: { agreementLimit?: number } = {}
): Promise<PropertyBillingHubData> {
  const limit = options.agreementLimit ?? 100;
  const [agreementsRes, activeStaysRes] = await Promise.all([
    client.listAgreementsForProperty(propertyId, {
      limit: limit + 1,
      offset: 0,
    }),
    client.listActiveStaysForProperty(propertyId, 200),
  ]);

  throwFirstError([agreementsRes, activeStaysRes]);

  const rawAgreementRows = (agreementsRes.data ?? []).filter(
    (a) => a.property_id === propertyId
  );
  const hasMoreAgreements = rawAgreementRows.length > limit;
  const pageAgreementRows = rawAgreementRows.slice(0, limit);

  const activeStayRows = (activeStaysRes.data ?? []).filter(
    (s) => s.property_id === propertyId && s.status === 'active'
  );

  const agreementIds = pageAgreementRows.map((a) => a.id);
  const stayIdSet = new Set<string>(pageAgreementRows.map((a) => a.stay_id));
  const tenantIdSet = new Set<string>();
  for (const a of pageAgreementRows) {
    tenantIdSet.add(a.tenant_id);
  }
  for (const s of activeStayRows) {
    tenantIdSet.add(s.tenant_id);
  }

  const stayIdsToFetch = [...stayIdSet];
  const tenantIdsToFetch = [...tenantIdSet];

  const [termsRes, periodsRes, staysRes, tenantsRes] = await Promise.all([
    agreementIds.length > 0
      ? client.listTermsForAgreementIds(propertyId, agreementIds)
      : Promise.resolve({ data: [] as RentAgreementTermDbRow[], error: null }),
    agreementIds.length > 0
      ? client.listBillingPeriodsForAgreementIds(propertyId, agreementIds, 1000)
      : Promise.resolve({ data: [] as RentBillingPeriodDbRow[], error: null }),
    stayIdsToFetch.length > 0
      ? client.listStaysForIds(propertyId, stayIdsToFetch)
      : Promise.resolve({
          data: [] as AgreementStayContextDbRow[],
          error: null,
        }),
    tenantIdsToFetch.length > 0
      ? client.listTenantsByIds(propertyId, tenantIdsToFetch)
      : Promise.resolve({
          data: [] as AgreementTenantSummaryDbRow[],
          error: null,
        }),
  ]);

  throwFirstError([termsRes, periodsRes, staysRes, tenantsRes]);

  const stayById = new Map<string, AgreementStayContextDbRow>();
  for (const s of staysRes.data ?? []) {
    if (s.property_id === propertyId) {
      stayById.set(s.id, s);
    }
  }
  for (const s of activeStayRows) {
    stayById.set(s.id, s);
  }

  const tenantById = new Map<string, AgreementTenantSummaryDbRow>();
  for (const t of tenantsRes.data ?? []) {
    if (t.property_id === propertyId) {
      tenantById.set(t.id, t);
    }
  }

  const bundles = assembleAgreementBundles(
    pageAgreementRows,
    termsRes.data ?? [],
    periodsRes.data ?? [],
    propertyId
  );

  const agreementStayIdsWithLiveOrDraft = new Set<string>();
  for (const bundle of bundles) {
    if (
      bundle.agreement.status === 'active' ||
      bundle.agreement.status === 'draft'
    ) {
      agreementStayIdsWithLiveOrDraft.add(bundle.agreement.stayId);
    }
  }

  const agreements: PropertyAgreementSummary[] = bundles.map((bundle) => {
    const tenant = tenantById.get(bundle.agreement.tenantId);
    const stay = stayById.get(bundle.agreement.stayId);
    const needsPeriodGeneration =
      (bundle.agreement.status === 'active' ||
        bundle.agreement.status === 'ended') &&
      bundle.billingSummary.calculatedPeriodCount === 0 &&
      bundle.agreement.endDate !== bundle.agreement.startDate;

    return {
      ...bundle,
      tenantName: tenant?.full_name ?? 'Resident',
      tenantStatus: tenant?.status ?? 'active',
      stayStatus: stay?.status ?? null,
      stayCheckInDate: stay?.check_in_date ?? null,
      stayCheckOutDate: stay?.check_out_date ?? null,
      needsPeriodGeneration,
    };
  });

  const activeStaysWithoutAgreement: ActiveStayWithoutAgreementSummary[] =
    activeStayRows
      .filter((s) => !agreementStayIdsWithLiveOrDraft.has(s.id))
      .map((s) => ({
        stayId: s.id,
        tenantId: s.tenant_id,
        tenantName: tenantById.get(s.tenant_id)?.full_name ?? 'Resident',
        checkInDate: s.check_in_date,
        previousStayId: s.previous_stay_id,
      }))
      .sort((a, b) => compareIsoDates(b.checkInDate, a.checkInDate));

  return {
    agreements,
    activeStaysWithoutAgreement,
    hasMoreAgreements,
  };
}

/**
 * Matches an agreement created during an ambiguous network drop against
 * authoritative stay agreements and terms. Only reconciles when a single
 * agreement matches all submitted fields cleanly.
 */
export function findAmbiguouslyCreatedAgreement(params: {
  bundles: readonly AgreementBundle[];
  propertyId: string;
  stayId: string;
  billingCycle: PersistedRentAgreement['billingCycle'];
  startDate: string;
  endDate: string | null;
  dueDay: number;
  agreementNumber: string | null;
  expectedStatus: 'draft' | 'active';
  initialRentAmountPaise: number;
}): AgreementBundle | null {
  const candidates = params.bundles.filter((bundle) => {
    const a = bundle.agreement;
    if (
      a.propertyId !== params.propertyId ||
      a.stayId !== params.stayId ||
      a.billingCycle !== params.billingCycle ||
      a.startDate !== params.startDate ||
      a.endDate !== params.endDate ||
      a.dueDay !== params.dueDay ||
      a.status !== params.expectedStatus
    ) {
      return false;
    }

    if (
      params.agreementNumber !== null &&
      a.agreementNumber?.toLowerCase() !== params.agreementNumber.toLowerCase()
    ) {
      return false;
    }

    return bundle.terms.some(
      (t) =>
        t.effectiveFrom === params.startDate &&
        t.rentAmountPaise === params.initialRentAmountPaise
    );
  });

  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * Verifies whether `generate_rent_billing_periods` succeeded server-side after
 * an ambiguous network interruption by comparing authoritative persisted periods
 * against the server preview schedule for the same throughDateExclusive.
 */
export function verifyGeneratedPeriodsMatchPreview(
  previewRows: readonly DatabaseSchedulePreviewRow[],
  persistedPeriods: readonly PersistedBillingPeriod[]
): boolean {
  return compareSchedulePreviewToPersisted(previewRows, persistedPeriods).matches;
}
