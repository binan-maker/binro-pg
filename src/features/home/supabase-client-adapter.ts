import type { TypedSupabaseClient } from '@/lib/supabase/types';

import type {
  HomeAgreementDbRow,
  HomeBedDbRow,
  HomeBillingPeriodDbRow,
  HomeBuildingDbRow,
  HomeDbClientLike,
  HomeDepositTransactionDbRow,
  HomeFloorDbRow,
  HomePaymentAllocationDbRow,
  HomePaymentDbRow,
  HomeRoomDbRow,
  HomeSecurityDepositDbRow,
  HomeStayDbRow,
  HomeTenantDbRow,
} from './types';

const BUILDING_COLUMNS =
  'id, property_id, name, is_active, created_by, created_at, updated_at' as const;
const FLOOR_COLUMNS =
  'id, property_id, building_id, floor_label, sort_order, is_active, created_by, created_at, updated_at' as const;
const ROOM_COLUMNS =
  'id, property_id, floor_id, room_label, is_active, created_by, created_at, updated_at' as const;
const BED_COLUMNS =
  'id, property_id, room_id, bed_label, is_active, created_by, created_at, updated_at' as const;
const STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, status' as const;
const TENANT_COLUMNS =
  'id, property_id, full_name, phone_e164, status' as const;
const AGREEMENT_COLUMNS =
  'id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, end_date, status' as const;
const BILLING_PERIOD_COLUMNS =
  'id, property_id, agreement_id, stay_id, tenant_id, period_start, period_end_exclusive, due_date, calculated_amount_paise, status' as const;
const PAYMENT_COLUMNS =
  'id, property_id, stay_id, tenant_id, payment_date, amount_paise, status' as const;
const ALLOCATION_COLUMNS =
  'id, property_id, payment_id, billing_period_id, stay_id, tenant_id, amount_paise, status' as const;
const DEPOSIT_COLUMNS =
  'id, property_id, stay_id, tenant_id, expected_amount_paise, status' as const;
const DEPOSIT_TXN_COLUMNS =
  'id, deposit_id, property_id, transaction_type, amount_paise, status' as const;

export function createHomeDbClientFromSupabase(
  supabase: TypedSupabaseClient
): HomeDbClientLike {
  return {
    async listBuildings(propertyId) {
      const { data, error } = await supabase
        .from('buildings')
        .select(BUILDING_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeBuildingDbRow[] | null, error };
    },

    async listFloors(propertyId) {
      const { data, error } = await supabase
        .from('floors')
        .select(FLOOR_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeFloorDbRow[] | null, error };
    },

    async listRooms(propertyId) {
      const { data, error } = await supabase
        .from('rooms')
        .select(ROOM_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeRoomDbRow[] | null, error };
    },

    async listBeds(propertyId) {
      const { data, error } = await supabase
        .from('beds')
        .select(BED_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeBedDbRow[] | null, error };
    },

    async listActiveStays(propertyId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeStayDbRow[] | null, error };
    },

    async listTenants(propertyId) {
      const { data, error } = await supabase
        .from('tenants')
        .select(TENANT_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeTenantDbRow[] | null, error };
    },

    async listAgreements(propertyId) {
      const { data, error } = await supabase
        .from('rent_agreements')
        .select(AGREEMENT_COLUMNS)
        .eq('property_id', propertyId)
        .order('id', { ascending: true });
      return { data: (data ?? null) as HomeAgreementDbRow[] | null, error };
    },

    async listBillingPeriods(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 500));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('rent_billing_periods')
        .select(BILLING_PERIOD_COLUMNS)
        .eq('property_id', propertyId)
        .order('period_start', { ascending: true })
        .order('id', { ascending: true })
        .range(safeOffset, safeOffset + safeLimit - 1);
      return { data: (data ?? null) as HomeBillingPeriodDbRow[] | null, error };
    },

    async listPayments(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 500));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('property_id', propertyId)
        .order('payment_date', { ascending: false })
        .order('id', { ascending: false })
        .range(safeOffset, safeOffset + safeLimit - 1);
      return { data: (data ?? null) as HomePaymentDbRow[] | null, error };
    },

    async listPaymentAllocations(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 500));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('payment_allocations')
        .select(ALLOCATION_COLUMNS)
        .eq('property_id', propertyId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(safeOffset, safeOffset + safeLimit - 1);
      return {
        data: (data ?? null) as HomePaymentAllocationDbRow[] | null,
        error,
      };
    },

    async listSecurityDeposits(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 500));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('security_deposits')
        .select(DEPOSIT_COLUMNS)
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(safeOffset, safeOffset + safeLimit - 1);
      return {
        data: (data ?? null) as HomeSecurityDepositDbRow[] | null,
        error,
      };
    },

    async listDepositTransactions(propertyId, { limit, offset }) {
      const safeLimit = Math.max(1, Math.min(limit, 500));
      const safeOffset = Math.max(0, offset);
      const { data, error } = await supabase
        .from('security_deposit_transactions')
        .select(DEPOSIT_TXN_COLUMNS)
        .eq('property_id', propertyId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(safeOffset, safeOffset + safeLimit - 1);
      return {
        data: (data ?? null) as HomeDepositTransactionDbRow[] | null,
        error,
      };
    },
  };
}
