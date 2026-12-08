import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type TableUpdate,
  type TypedSupabaseClient,
} from '@/lib/supabase';

import type {
  AgreementClientResolverResult,
  AgreementDbClientLike,
  AgreementStayContextDbRow,
  AgreementTenantSummaryDbRow,
} from './types';

const AGREEMENT_COLUMNS =
  'id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, end_date, due_day, status, notes, created_by, updated_by, created_at, updated_at' as const;

const TERM_COLUMNS =
  'id, property_id, agreement_id, effective_from, rent_amount_paise, notes, created_by, created_at' as const;

const BILLING_PERIOD_COLUMNS =
  'id, property_id, agreement_id, stay_id, tenant_id, billing_cycle, period_start, period_end_exclusive, due_date, occupied_days, denominator_days, calculated_amount_paise, term_slices, status, created_by, created_at' as const;

const STAY_CONTEXT_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, check_out_date, status' as const;

const TENANT_SUMMARY_COLUMNS = 'id, property_id, full_name, status' as const;

export function createAgreementDbClientFromSupabase(
  supabase: TypedSupabaseClient
): AgreementDbClientLike {
  return {
    async listAgreementsForTenant(propertyId, tenantId, limit = 100) {
      const { data, error } = await supabase
        .from('rent_agreements')
        .select(AGREEMENT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('tenant_id', tenantId)
        .order('start_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit);

      return { data: data ?? null, error };
    },

    async listAgreementsForStay(propertyId, stayId) {
      const { data, error } = await supabase
        .from('rent_agreements')
        .select(AGREEMENT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('stay_id', stayId)
        .order('start_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(50);

      return { data: data ?? null, error };
    },

    async getAgreementById(propertyId, agreementId) {
      const { data, error } = await supabase
        .from('rent_agreements')
        .select(AGREEMENT_COLUMNS)
        .eq('id', agreementId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async listAgreementsForProperty(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 250));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('rent_agreements')
        .select(AGREEMENT_COLUMNS)
        .eq('property_id', propertyId)
        .order('start_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(safeOffset, safeOffset + safeLimit - 1);

      return { data: data ?? null, error };
    },

    async listTermsForAgreementIds(propertyId, agreementIds) {
      if (agreementIds.length === 0) {
        return { data: [], error: null };
      }

      const { data, error } = await supabase
        .from('rent_agreement_terms')
        .select(TERM_COLUMNS)
        .eq('property_id', propertyId)
        .in('agreement_id', [...agreementIds])
        .order('effective_from', { ascending: true })
        .limit(500);

      return { data: data ?? null, error };
    },

    async listBillingPeriodsForAgreementIds(
      propertyId,
      agreementIds,
      limit = 500
    ) {
      if (agreementIds.length === 0) {
        return { data: [], error: null };
      }

      const { data, error } = await supabase
        .from('rent_billing_periods')
        .select(BILLING_PERIOD_COLUMNS)
        .eq('property_id', propertyId)
        .in('agreement_id', [...agreementIds])
        .order('period_start', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(limit);

      return { data: data ?? null, error };
    },

    async getStayById(propertyId, stayId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_CONTEXT_COLUMNS)
        .eq('id', stayId)
        .eq('property_id', propertyId)
        .maybeSingle();

      const row: AgreementStayContextDbRow | null = data
        ? {
            id: data.id,
            property_id: data.property_id,
            tenant_id: data.tenant_id,
            bed_id: data.bed_id,
            previous_stay_id: data.previous_stay_id,
            check_in_date: data.check_in_date,
            check_out_date: data.check_out_date,
            status: data.status,
          }
        : null;

      return { data: row, error };
    },

    async listStaysForIds(propertyId, stayIds) {
      if (stayIds.length === 0) {
        return { data: [], error: null };
      }

      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_CONTEXT_COLUMNS)
        .eq('property_id', propertyId)
        .in('id', [...stayIds])
        .limit(250);

      const rows: AgreementStayContextDbRow[] | null = data
        ? data.map((item) => ({
            id: item.id,
            property_id: item.property_id,
            tenant_id: item.tenant_id,
            bed_id: item.bed_id,
            previous_stay_id: item.previous_stay_id,
            check_in_date: item.check_in_date,
            check_out_date: item.check_out_date,
            status: item.status,
          }))
        : null;

      return { data: rows, error };
    },

    async listActiveStaysForProperty(propertyId, limit = 200) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_CONTEXT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .order('check_in_date', { ascending: false })
        .limit(limit);

      const rows: AgreementStayContextDbRow[] | null = data
        ? data.map((item) => ({
            id: item.id,
            property_id: item.property_id,
            tenant_id: item.tenant_id,
            bed_id: item.bed_id,
            previous_stay_id: item.previous_stay_id,
            check_in_date: item.check_in_date,
            check_out_date: item.check_out_date,
            status: item.status,
          }))
        : null;

      return { data: rows, error };
    },

    async listTenantsByIds(propertyId, tenantIds) {
      if (tenantIds.length === 0) {
        return { data: [], error: null };
      }

      const { data, error } = await supabase
        .from('tenants')
        .select(TENANT_SUMMARY_COLUMNS)
        .eq('property_id', propertyId)
        .in('id', [...tenantIds])
        .limit(250);

      const rows: AgreementTenantSummaryDbRow[] | null = data
        ? data.map((item) => ({
            id: item.id,
            property_id: item.property_id,
            full_name: item.full_name,
            status: item.status,
          }))
        : null;

      return { data: rows, error };
    },

    async createRentAgreement(payload) {
      const { data, error } = await supabase.rpc('create_rent_agreement', {
        p_property_id: payload.propertyId,
        p_stay_id: payload.stayId,
        p_billing_cycle: payload.billingCycle,
        p_start_date: payload.startDate,
        p_rent_amount_paise: payload.rentAmountPaise,
        p_due_day: payload.dueDay,
        p_end_date: payload.endDate,
        p_agreement_number: payload.agreementNumber,
        p_activate: payload.activate,
        p_notes: payload.notes,
        p_term_notes: payload.termNotes,
      });

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async updateDraftAgreement(propertyId, agreementId, patch) {
      const updatePatch: TableUpdate<'rent_agreements'> = {};
      if (patch.agreement_number !== undefined) {
        updatePatch.agreement_number = patch.agreement_number;
      }
      if (patch.billing_cycle !== undefined) {
        updatePatch.billing_cycle = patch.billing_cycle;
      }
      if (patch.start_date !== undefined) {
        updatePatch.start_date = patch.start_date;
      }
      if (patch.end_date !== undefined) {
        updatePatch.end_date = patch.end_date;
      }
      if (patch.due_day !== undefined) {
        updatePatch.due_day = patch.due_day;
      }
      if (patch.notes !== undefined) {
        updatePatch.notes = patch.notes;
      }

      const { data, error } = await supabase
        .from('rent_agreements')
        .update(updatePatch)
        .eq('id', agreementId)
        .eq('property_id', propertyId)
        .eq('status', 'draft')
        .select(AGREEMENT_COLUMNS)
        .single();

      return { data: data ?? null, error };
    },

    async transitionAgreementStatus(
      propertyId,
      agreementId,
      expectedCurrentStatus,
      patch
    ) {
      if (
        expectedCurrentStatus === 'draft' &&
        patch.status === 'active' &&
        patch.end_date === undefined
      ) {
        const { data, error } = await supabase
          .rpc('activate_rent_agreement', {
            p_property_id: propertyId,
            p_agreement_id: agreementId,
          })
          .single();

        return { data: data ?? null, error };
      }

      const updatePatch: TableUpdate<'rent_agreements'> = {
        status: patch.status,
      };
      if (patch.end_date !== undefined) {
        updatePatch.end_date = patch.end_date;
      }

      const { data, error } = await supabase
        .from('rent_agreements')
        .update(updatePatch)
        .eq('id', agreementId)
        .eq('property_id', propertyId)
        .eq('status', expectedCurrentStatus)
        .select(AGREEMENT_COLUMNS)
        .single();

      return { data: data ?? null, error };
    },

    async insertAgreementTerm(payload) {
      const { data, error } = await supabase
        .from('rent_agreement_terms')
        .insert({
          property_id: payload.propertyId,
          agreement_id: payload.agreementId,
          effective_from: payload.effectiveFrom,
          rent_amount_paise: payload.rentAmountPaise,
          notes: payload.notes,
          created_by: payload.createdBy,
        })
        .select(TERM_COLUMNS)
        .single();

      return { data: data ?? null, error };
    },

    async updateDraftAgreementTerm(propertyId, agreementId, termId, patch) {
      const updatePatch: TableUpdate<'rent_agreement_terms'> = {};
      if (patch.effective_from !== undefined) {
        updatePatch.effective_from = patch.effective_from;
      }
      if (patch.rent_amount_paise !== undefined) {
        updatePatch.rent_amount_paise = patch.rent_amount_paise;
      }
      if (patch.notes !== undefined) {
        updatePatch.notes = patch.notes;
      }

      const { data, error } = await supabase
        .from('rent_agreement_terms')
        .update(updatePatch)
        .eq('id', termId)
        .eq('agreement_id', agreementId)
        .eq('property_id', propertyId)
        .select(TERM_COLUMNS)
        .single();

      return { data: data ?? null, error };
    },

    async previewAgreementRentSchedule(agreementId, throughDateExclusive) {
      const { data, error } = await supabase.rpc(
        'preview_agreement_rent_schedule',
        {
          p_agreement_id: agreementId,
          p_through_date_exclusive: throughDateExclusive,
        }
      );

      return { data: data ?? null, error };
    },

    async generateRentBillingPeriods(agreementId, throughDateExclusive) {
      const { data, error } = await supabase.rpc(
        'generate_rent_billing_periods',
        {
          p_agreement_id: agreementId,
          p_through_date_exclusive: throughDateExclusive,
        }
      );

      return {
        data: typeof data === 'number' ? data : null,
        error,
      };
    },
  };
}

export function resolveSingletonAgreementClient(): AgreementClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new SupabaseConfigurationError(
        initResult.message,
        initResult.issues
      ),
      message: initResult.message,
    };
  }

  return {
    ok: true,
    client: createAgreementDbClientFromSupabase(initResult.client),
  };
}
