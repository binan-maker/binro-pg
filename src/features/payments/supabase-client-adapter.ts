import type { Json, TypedSupabaseClient } from '@/lib/supabase/types';

import {
  getEntityTypesForAuditCategory,
  isValidAuditCategory,
  validateAuditCursor,
} from './audit-history';
import type {
  FinancialAuditCursor,
  FinancialAuditLogSummaryDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentPostgrestErrorLike,
  PaymentQueryListResponse,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from './types';
import { isValidUuid } from './validation';

export const PAYMENT_METHOD_COLUMNS =
  'code, label, requires_reference, is_active, sort_order, created_at' as const;

export const PAYMENT_COLUMNS =
  'id, property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, reference, notes, status, supersedes_payment_id, reversed_at, reversed_by, reversal_reason, idempotency_key, idempotency_request_hash, recorded_by, created_at, updated_at' as const;

export const PAYMENT_ALLOCATION_COLUMNS =
  'id, payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, status, allocation_source, reconciled_from_allocation_id, reversed_at, reversed_by, reversal_reason, created_by, created_at, updated_at' as const;

export const AUDIT_LOG_SUMMARY_COLUMNS =
  'id, property_id, stay_id, tenant_id, entity_type, entity_id, payment_id, payment_allocation_id, security_deposit_id, security_deposit_transaction_id, billing_period_id, action, amount_paise, reason, before_data, after_data, created_at' as const;

export const AUDIT_LOG_COLUMNS = AUDIT_LOG_SUMMARY_COLUMNS;

const PAYMENT_STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, check_out_date, status' as const;

const PAYMENT_TENANT_COLUMNS = 'id, property_id, full_name, status' as const;

const PAYMENT_BILLING_PERIOD_COLUMNS =
  'id, property_id, agreement_id, stay_id, tenant_id, billing_cycle, period_start, period_end_exclusive, due_date, occupied_days, denominator_days, calculated_amount_paise, status, created_at' as const;

const IN_CHUNK_SIZE = 150;

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => id.length > 0))];
}

async function runChunkedInQuery<Row>(
  ids: readonly string[],
  fetchChunk: (chunk: readonly string[]) => Promise<PaymentQueryListResponse<Row>>
): Promise<PaymentQueryListResponse<Row>> {
  const deduped = uniqueIds(ids);
  if (deduped.length === 0) {
    return { data: [], error: null };
  }

  const combined: Row[] = [];
  for (let i = 0; i < deduped.length; i += IN_CHUNK_SIZE) {
    const chunk = deduped.slice(i, i + IN_CHUNK_SIZE);
    const res = await fetchChunk(chunk);
    if (res.error) {
      return { data: null, error: res.error };
    }
    if (res.data) {
      combined.push(...res.data);
    }
  }

  return { data: combined, error: null };
}

function toJsonAllocations(
  allocations: readonly { billing_period_id: string; amount_paise: number }[] | null
): Json | null {
  if (!allocations || allocations.length === 0) {
    return null;
  }
  return allocations.map((item) => ({
    billing_period_id: item.billing_period_id,
    amount_paise: item.amount_paise,
  }));
}

export function createPaymentDbClientFromSupabase(
  supabase: TypedSupabaseClient
): PaymentDbClientLike {
  return {
    async listPaymentMethods() {
      const { data, error } = await supabase
        .from('payment_methods')
        .select(PAYMENT_METHOD_COLUMNS)
        .order('sort_order', { ascending: true })
        .order('code', { ascending: true });

      return { data: data ?? null, error };
    },

    async listPaymentsForProperty(propertyId, options) {
      const safeLimit = Math.max(1, Math.min(options.limit, 251));
      const safeOffset = Math.max(0, options.offset);

      let query = supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('property_id', propertyId);

      if (options.statusFilter && options.statusFilter !== 'all') {
        query = query.eq('status', options.statusFilter);
      }

      const { data, error } = await query
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(safeOffset, safeOffset + safeLimit - 1);

      return { data: data ?? null, error };
    },

    async listPaymentsForStay(propertyId, stayId) {
      const { data, error } = await supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('stay_id', stayId)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(500);

      return { data: data ?? null, error };
    },

    async getPaymentById(propertyId, paymentId) {
      const { data, error } = await supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('id', paymentId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async getPaymentByIdempotencyKey(propertyId, idempotencyKey) {
      const { data, error } = await supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async getPaymentBySupersedesPaymentId(propertyId, supersedesPaymentId) {
      const { data, error } = await supabase
        .from('payments')
        .select(PAYMENT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('supersedes_payment_id', supersedesPaymentId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async listSupersedingPaymentsForIds(propertyId, supersededPaymentIds) {
      return runChunkedInQuery(supersededPaymentIds, async (chunk) => {
        const { data, error } = await supabase
          .from('payments')
          .select(PAYMENT_COLUMNS)
          .eq('property_id', propertyId)
          .in('supersedes_payment_id', [...chunk]);

        return { data: data ?? null, error };
      });
    },

    async getAllocationById(propertyId, allocationId) {
      const { data, error } = await supabase
        .from('payment_allocations')
        .select(PAYMENT_ALLOCATION_COLUMNS)
        .eq('id', allocationId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async listAllocationsForPaymentIds(propertyId, paymentIds) {
      return runChunkedInQuery(paymentIds, async (chunk) => {
        const { data, error } = await supabase
          .from('payment_allocations')
          .select(PAYMENT_ALLOCATION_COLUMNS)
          .eq('property_id', propertyId)
          .in('payment_id', [...chunk])
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(1000);

        return { data: data ?? null, error };
      });
    },

    async listAllocationsForStay(propertyId, stayId) {
      const { data, error } = await supabase
        .from('payment_allocations')
        .select(PAYMENT_ALLOCATION_COLUMNS)
        .eq('property_id', propertyId)
        .eq('stay_id', stayId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(1000);

      return { data: data ?? null, error };
    },

    async listBillingPeriodsForIds(propertyId, periodIds) {
      return runChunkedInQuery(periodIds, async (chunk) => {
        const { data, error } = await supabase
          .from('rent_billing_periods')
          .select(PAYMENT_BILLING_PERIOD_COLUMNS)
          .eq('property_id', propertyId)
          .in('id', [...chunk]);

        const rows: PaymentBillingPeriodDbRow[] | null = data
          ? data.map((row) => ({
              id: row.id,
              property_id: row.property_id,
              agreement_id: row.agreement_id,
              stay_id: row.stay_id,
              tenant_id: row.tenant_id,
              billing_cycle: row.billing_cycle,
              period_start: row.period_start,
              period_end_exclusive: row.period_end_exclusive,
              due_date: row.due_date,
              occupied_days: row.occupied_days,
              denominator_days: row.denominator_days,
              calculated_amount_paise: row.calculated_amount_paise,
              status: row.status,
              created_at: row.created_at,
            }))
          : null;

        return { data: rows, error };
      });
    },

    async listBillingPeriodsForStay(propertyId, stayId) {
      const { data, error } = await supabase
        .from('rent_billing_periods')
        .select(PAYMENT_BILLING_PERIOD_COLUMNS)
        .eq('property_id', propertyId)
        .eq('stay_id', stayId)
        .order('period_start', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(500);

      const rows: PaymentBillingPeriodDbRow[] | null = data
        ? data.map((row) => ({
            id: row.id,
            property_id: row.property_id,
            agreement_id: row.agreement_id,
            stay_id: row.stay_id,
            tenant_id: row.tenant_id,
            billing_cycle: row.billing_cycle,
            period_start: row.period_start,
            period_end_exclusive: row.period_end_exclusive,
            due_date: row.due_date,
            occupied_days: row.occupied_days,
            denominator_days: row.denominator_days,
            calculated_amount_paise: row.calculated_amount_paise,
            status: row.status,
            created_at: row.created_at,
          }))
        : null;

      return { data: rows, error };
    },

    async getStayById(propertyId, stayId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(PAYMENT_STAY_COLUMNS)
        .eq('id', stayId)
        .eq('property_id', propertyId)
        .maybeSingle();

      const row: PaymentStayContextDbRow | null = data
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

    async listStaysForTenant(propertyId, tenantId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(PAYMENT_STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('tenant_id', tenantId)
        .order('check_in_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(100);

      const rows: PaymentStayContextDbRow[] | null = data
        ? data.map((row) => ({
            id: row.id,
            property_id: row.property_id,
            tenant_id: row.tenant_id,
            bed_id: row.bed_id,
            previous_stay_id: row.previous_stay_id,
            check_in_date: row.check_in_date,
            check_out_date: row.check_out_date,
            status: row.status,
          }))
        : null;

      return { data: rows, error };
    },

    async listStaysForIds(propertyId, stayIds) {
      return runChunkedInQuery(stayIds, async (chunk) => {
        const { data, error } = await supabase
          .from('tenant_stays')
          .select(PAYMENT_STAY_COLUMNS)
          .eq('property_id', propertyId)
          .in('id', [...chunk]);

        const rows: PaymentStayContextDbRow[] | null = data
          ? data.map((row) => ({
              id: row.id,
              property_id: row.property_id,
              tenant_id: row.tenant_id,
              bed_id: row.bed_id,
              previous_stay_id: row.previous_stay_id,
              check_in_date: row.check_in_date,
              check_out_date: row.check_out_date,
              status: row.status,
            }))
          : null;

        return { data: rows, error };
      });
    },

    async listTenantsByIds(propertyId, tenantIds) {
      return runChunkedInQuery(tenantIds, async (chunk) => {
        const { data, error } = await supabase
          .from('tenants')
          .select(PAYMENT_TENANT_COLUMNS)
          .eq('property_id', propertyId)
          .in('id', [...chunk]);

        const rows: PaymentTenantSummaryDbRow[] | null = data
          ? data.map((row) => ({
              id: row.id,
              property_id: row.property_id,
              full_name: row.full_name,
              status: row.status,
            }))
          : null;

        return { data: rows, error };
      });
    },

    async listFinancialAuditLogsForPayment(propertyId, paymentId, allocationIds) {
      const paymentAuditPromise = supabase
        .from('financial_audit_logs')
        .select(AUDIT_LOG_SUMMARY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('payment_id', paymentId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(200);

      const allocAuditPromise =
        allocationIds.length > 0
          ? runChunkedInQuery(allocationIds, async (chunk) => {
              const { data, error } = await supabase
                .from('financial_audit_logs')
                .select(AUDIT_LOG_SUMMARY_COLUMNS)
                .eq('property_id', propertyId)
                .in('payment_allocation_id', [...chunk])
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .limit(250);

              return { data: data ?? null, error };
            })
          : Promise.resolve({
              data: [] as FinancialAuditLogSummaryDbRow[],
              error: null,
            });

      const [payAuditRes, allocAuditRes] = await Promise.all([
        paymentAuditPromise,
        allocAuditPromise,
      ]);

      const firstErr: PaymentPostgrestErrorLike | null =
        payAuditRes.error ?? allocAuditRes.error ?? null;
      if (firstErr) {
        return { data: null, error: firstErr };
      }

      const byId = new Map<string, FinancialAuditLogSummaryDbRow>();
      for (const row of payAuditRes.data ?? []) {
        byId.set(row.id, row);
      }
      for (const row of allocAuditRes.data ?? []) {
        byId.set(row.id, row);
      }

      const sorted = [...byId.values()].sort((a, b) => {
        const timeDiff = b.created_at.localeCompare(a.created_at);
        if (timeDiff !== 0) {
          return timeDiff;
        }
        return b.id.localeCompare(a.id);
      });

      return { data: sorted, error: null };
    },

    async listFinancialAuditLogsForProperty(propertyId, options) {
      if (!isValidUuid(propertyId)) {
        return {
          data: null,
          error: {
            code: '22P02',
            message: 'Invalid property identifier for financial audit query.',
          },
        };
      }

      const category = options.category ?? 'all';
      if (!isValidAuditCategory(category)) {
        return {
          data: null,
          error: {
            code: '22023',
            message: 'Invalid financial audit event category filter.',
          },
        };
      }

      let validatedCursor: FinancialAuditCursor | null = null;
      if (options.cursor !== undefined && options.cursor !== null) {
        const cursorCheck = validateAuditCursor(options.cursor);
        if (!cursorCheck.ok) {
          return {
            data: null,
            error: {
              code: '22023',
              message: cursorCheck.error,
            },
          };
        }
        validatedCursor = cursorCheck.cursor;
      }

      const safeLimit = Number.isFinite(options.limit)
        ? Math.max(1, Math.min(Math.trunc(options.limit), 101))
        : 26;

      let query = supabase
        .from('financial_audit_logs')
        .select(AUDIT_LOG_SUMMARY_COLUMNS)
        .eq('property_id', propertyId.trim());

      if (category !== 'all') {
        const entityTypes = getEntityTypesForAuditCategory(category);
        query = query.in('entity_type', [...entityTypes]);
      }

      if (validatedCursor) {
        query = query.or(
          `created_at.lt.${validatedCursor.createdAt},and(created_at.eq.${validatedCursor.createdAt},id.lt.${validatedCursor.id})`
        );
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(safeLimit);

      return { data: data ?? null, error };
    },

    async recordRentPayment(payload) {
      const { data, error } = await supabase.rpc('record_rent_payment', {
        p_stay_id: payload.stayId,
        p_payment_date: payload.paymentDate,
        p_amount_paise: payload.amountPaise,
        p_payment_method_code: payload.paymentMethodCode,
        p_reference: payload.reference,
        p_notes: payload.notes,
        p_allocations: toJsonAllocations(payload.allocations),
        p_idempotency_key: payload.idempotencyKey,
      });

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async allocatePaymentToPeriod(payload) {
      const { data, error } = await supabase.rpc(
        'allocate_payment_to_period',
        {
          p_payment_id: payload.paymentId,
          p_billing_period_id: payload.billingPeriodId,
          p_amount_paise: payload.amountPaise,
        }
      );

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async reversePaymentAllocation(payload) {
      const { error } = await supabase.rpc('reverse_payment_allocation', {
        p_allocation_id: payload.allocationId,
        p_reversal_reason: payload.reversalReason,
      });

      return { error: error ?? null };
    },

    async reverseRentPayment(payload) {
      const { error } = await supabase.rpc('reverse_rent_payment', {
        p_payment_id: payload.paymentId,
        p_reversal_reason: payload.reversalReason,
      });

      return { error: error ?? null };
    },

    async recordReplacementPayment(payload) {
      const { data, error } = await supabase.rpc(
        'record_replacement_payment',
        {
          p_supersedes_payment_id: payload.supersedesPaymentId,
          p_payment_date: payload.paymentDate,
          p_amount_paise: payload.amountPaise,
          p_payment_method_code: payload.paymentMethodCode,
          p_reference: payload.reference,
          p_notes: payload.notes,
          p_allocations: toJsonAllocations(payload.allocations),
        }
      );

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },
  };
}
