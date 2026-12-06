import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type TableUpdate,
  type TypedSupabaseClient,
} from '@/lib/supabase';

import type {
  StayActiveTenantDbRow,
  StayClientResolverResult,
  StayDbClientLike,
  StayDbRow,
  StayRentAgreementPrecheckDbRow,
  StaySecurityDepositPrecheckDbRow,
} from './types';

const STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, check_out_date, status, notes, created_by, closed_by, created_at, updated_at' as const;

const ACTIVE_TENANT_COLUMNS =
  'id, property_id, full_name, phone_e164, status' as const;

export function createStayDbClientFromSupabase(
  supabase: TypedSupabaseClient
): StayDbClientLike {
  return {
    async getStayById(propertyId, stayId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_COLUMNS)
        .eq('id', stayId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return {
        data: (data ?? null) as StayDbRow | null,
        error,
      };
    },

    async listStaysForTenant(propertyId, tenantId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('tenant_id', tenantId)
        .order('check_in_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      return {
        data: (data ?? null) as StayDbRow[] | null,
        error,
      };
    },

    async listActiveStaysForProperty(propertyId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active');

      return {
        data: (data ?? null) as StayDbRow[] | null,
        error,
      };
    },

    async listActiveTenantsForProperty(propertyId) {
      const { data, error } = await supabase
        .from('tenants')
        .select(ACTIVE_TENANT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .order('full_name', { ascending: true })
        .order('id', { ascending: true });

      return {
        data: (data ?? null) as StayActiveTenantDbRow[] | null,
        error,
      };
    },

    async getTenantSummary(propertyId, tenantId) {
      const { data, error } = await supabase
        .from('tenants')
        .select(ACTIVE_TENANT_COLUMNS)
        .eq('id', tenantId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return {
        data: (data ?? null) as StayActiveTenantDbRow | null,
        error,
      };
    },

    async insertStay({
      propertyId,
      tenantId,
      bedId,
      checkInDate,
      notes,
      createdBy,
    }) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .insert({
          property_id: propertyId,
          tenant_id: tenantId,
          bed_id: bedId,
          check_in_date: checkInDate,
          status: 'active',
          notes,
          created_by: createdBy,
        })
        .select(STAY_COLUMNS)
        .single();

      return {
        data: (data ?? null) as StayDbRow | null,
        error,
      };
    },

    async transferTenantBed({ stayId, targetBedId, transferDate, notes }) {
      const { data, error } = await supabase.rpc('transfer_tenant_bed', {
        p_stay_id: stayId,
        p_target_bed_id: targetBedId,
        p_transfer_date: transferDate,
        p_notes: notes,
      });

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async vacateStay({ propertyId, stayId, checkOutDate, closedBy, notes }) {
      const patch: TableUpdate<'tenant_stays'> = {
        status: 'vacated',
        check_out_date: checkOutDate,
        closed_by: closedBy,
      };
      if (notes !== undefined) {
        patch.notes = notes;
      }

      const { data, error } = await supabase
        .from('tenant_stays')
        .update(patch)
        .eq('id', stayId)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .select(STAY_COLUMNS)
        .single();

      return {
        data: (data ?? null) as StayDbRow | null,
        error,
      };
    },

    async updateActiveStayNotes({ propertyId, stayId, notes }) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .update({ notes })
        .eq('id', stayId)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .select(STAY_COLUMNS)
        .single();

      return {
        data: (data ?? null) as StayDbRow | null,
        error,
      };
    },

    async getStayFinancialPrecheck(propertyId, stayId) {
      const [agreementsRes, depositRes] = await Promise.all([
        supabase
          .from('rent_agreements')
          .select('id, status, start_date, end_date')
          .eq('property_id', propertyId)
          .eq('stay_id', stayId)
          .in('status', ['draft', 'active']),
        supabase
          .from('security_deposits')
          .select('id, status')
          .eq('property_id', propertyId)
          .eq('stay_id', stayId)
          .maybeSingle(),
      ]);

      return {
        agreements: {
          data: (agreementsRes.data ?? null) as StayRentAgreementPrecheckDbRow[] | null,
          error: agreementsRes.error,
        },
        deposit: {
          data: (depositRes.data ?? null) as StaySecurityDepositPrecheckDbRow | null,
          error: depositRes.error,
        },
      };
    },
  };
}

export function resolveSingletonStayClient(): StayClientResolverResult {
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
    client: createStayDbClientFromSupabase(initResult.client),
  };
}
