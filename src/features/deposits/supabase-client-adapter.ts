import {
  AUDIT_LOG_SUMMARY_COLUMNS,
  PAYMENT_METHOD_COLUMNS,
} from '@/features/payments/supabase-client-adapter';
import type { FinancialAuditLogSummaryDbRow } from '@/features/payments/types';
import { isValidUuid } from '@/features/payments/validation';
import type { TypedSupabaseClient } from '@/lib/supabase/types';

import type {
  DepositDbClientLike,
  DepositQueryListResponse,
  DepositStayContextDbRow,
  DepositTenantSummaryDbRow,
} from './types';

export const SECURITY_DEPOSIT_COLUMNS =
  'id, property_id, stay_id, tenant_id, expected_amount_paise, status, notes, settled_at, settled_by, settlement_notes, created_by, created_at, updated_at' as const;

export const SECURITY_DEPOSIT_TRANSACTION_COLUMNS =
  'id, deposit_id, property_id, stay_id, tenant_id, transaction_type, transaction_date, amount_paise, payment_method_code, reference, reason, status, reversed_at, reversed_by, reversal_reason, idempotency_key, idempotency_request_hash, recorded_by, created_at, updated_at' as const;

const DEPOSIT_STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, check_out_date, status' as const;

const DEPOSIT_TENANT_COLUMNS =
  'id, property_id, full_name, phone_e164, status' as const;

const IN_CHUNK_SIZE = 150;

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => id.trim().length > 0))];
}

async function runChunkedInQuery<Row>(
  ids: readonly string[],
  fetchChunk: (chunk: readonly string[]) => Promise<DepositQueryListResponse<Row>>
): Promise<DepositQueryListResponse<Row>> {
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

export function createDepositDbClientFromSupabase(
  supabase: TypedSupabaseClient
): DepositDbClientLike {
  return {
    async listPaymentMethods() {
      const { data, error } = await supabase
        .from('payment_methods')
        .select(PAYMENT_METHOD_COLUMNS)
        .order('sort_order', { ascending: true })
        .order('code', { ascending: true });

      return { data: data ?? null, error };
    },

    async listDepositsForProperty(propertyId, options) {
      const safeLimit = Math.max(1, Math.min(options.limit, 251));
      const safeOffset = Math.max(0, options.offset);

      let query = supabase
        .from('security_deposits')
        .select(SECURITY_DEPOSIT_COLUMNS)
        .eq('property_id', propertyId);

      if (options.statusFilter && options.statusFilter !== 'all') {
        query = query.eq('status', options.statusFilter);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(safeOffset, safeOffset + safeLimit - 1);

      return { data: data ?? null, error };
    },

    async listAllDepositsForProperty(propertyId) {
      const { data, error } = await supabase
        .from('security_deposits')
        .select(SECURITY_DEPOSIT_COLUMNS)
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(500);

      return { data: data ?? null, error };
    },

    async getDepositById(propertyId, depositId) {
      const { data, error } = await supabase
        .from('security_deposits')
        .select(SECURITY_DEPOSIT_COLUMNS)
        .eq('id', depositId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async getDepositByStayId(propertyId, stayId) {
      const { data, error } = await supabase
        .from('security_deposits')
        .select(SECURITY_DEPOSIT_COLUMNS)
        .eq('property_id', propertyId)
        .eq('stay_id', stayId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async listDepositTransactionsForDeposit(propertyId, depositId, options) {
      let query = supabase
        .from('security_deposit_transactions')
        .select(SECURITY_DEPOSIT_TRANSACTION_COLUMNS)
        .eq('property_id', propertyId)
        .eq('deposit_id', depositId);

      if (options?.typeFilter && options.typeFilter !== 'all') {
        query = query.eq('transaction_type', options.typeFilter);
      }

      if (options?.statusFilter && options.statusFilter !== 'all') {
        query = query.eq('status', options.statusFilter);
      }

      query = query
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (typeof options?.limit === 'number') {
        const safeLimit = Math.max(1, Math.min(options.limit, 251));
        const safeOffset = Math.max(0, options.offset ?? 0);
        query = query.range(safeOffset, safeOffset + safeLimit - 1);
      } else {
        query = query.limit(500);
      }

      const { data, error } = await query;
      return { data: data ?? null, error };
    },

    async listDepositTransactionsForDeposits(propertyId, depositIds) {
      return runChunkedInQuery(depositIds, async (chunk) => {
        const { data, error } = await supabase
          .from('security_deposit_transactions')
          .select(SECURITY_DEPOSIT_TRANSACTION_COLUMNS)
          .eq('property_id', propertyId)
          .in('deposit_id', [...chunk])
          .order('transaction_date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });

        return { data: data ?? null, error };
      });
    },

    async getDepositTransactionById(propertyId, transactionId) {
      const { data, error } = await supabase
        .from('security_deposit_transactions')
        .select(SECURITY_DEPOSIT_TRANSACTION_COLUMNS)
        .eq('id', transactionId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async getDepositTransactionByIdempotencyKey(propertyId, idempotencyKey) {
      const { data, error } = await supabase
        .from('security_deposit_transactions')
        .select(SECURITY_DEPOSIT_TRANSACTION_COLUMNS)
        .eq('property_id', propertyId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      return { data: data ?? null, error };
    },

    async listStaysByIds(propertyId, stayIds) {
      return runChunkedInQuery<DepositStayContextDbRow>(
        stayIds,
        async (chunk) => {
          const { data, error } = await supabase
            .from('tenant_stays')
            .select(DEPOSIT_STAY_COLUMNS)
            .eq('property_id', propertyId)
            .in('id', [...chunk]);

          return { data: data ?? null, error };
        }
      );
    },

    async listActiveStaysForProperty(propertyId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(DEPOSIT_STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active')
        .order('check_in_date', { ascending: false })
        .order('id', { ascending: false })
        .limit(500);

      return { data: data ?? null, error };
    },

    async listTenantsByIds(propertyId, tenantIds) {
      return runChunkedInQuery<DepositTenantSummaryDbRow>(
        tenantIds,
        async (chunk) => {
          const { data, error } = await supabase
            .from('tenants')
            .select(DEPOSIT_TENANT_COLUMNS)
            .eq('property_id', propertyId)
            .in('id', [...chunk]);

          return { data: data ?? null, error };
        }
      );
    },

    async listAuditLogsForDeposit(propertyId, depositId, transactionIds) {
      if (!isValidUuid(propertyId) || !isValidUuid(depositId)) {
        return {
          data: null,
          error: {
            code: '22P02',
            message: 'Invalid property or deposit identifier for audit lookup.',
          },
        };
      }

      const depositAuditRes = await supabase
        .from('financial_audit_logs')
        .select(AUDIT_LOG_SUMMARY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('security_deposit_id', depositId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(100);

      if (depositAuditRes.error) {
        return { data: null, error: depositAuditRes.error };
      }

      const validTxnIds = uniqueIds(transactionIds).filter((id) =>
        isValidUuid(id)
      );
      const txnAuditRes = await runChunkedInQuery<FinancialAuditLogSummaryDbRow>(
        validTxnIds,
        async (chunk) => {
          const { data, error } = await supabase
            .from('financial_audit_logs')
            .select(AUDIT_LOG_SUMMARY_COLUMNS)
            .eq('property_id', propertyId)
            .in('security_deposit_transaction_id', [...chunk])
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });

          return { data: data ?? null, error };
        }
      );

      if (txnAuditRes.error) {
        return { data: null, error: txnAuditRes.error };
      }

      const byId = new Map<string, FinancialAuditLogSummaryDbRow>();
      for (const row of depositAuditRes.data ?? []) {
        byId.set(row.id, row);
      }
      for (const row of txnAuditRes.data ?? []) {
        byId.set(row.id, row);
      }

      const combined = Array.from(byId.values()).sort((a, b) => {
        const cmp = b.created_at.localeCompare(a.created_at);
        return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
      });

      return { data: combined, error: null };
    },

    async createSecurityDeposit({ stayId, expectedAmountPaise, notes }) {
      const { data, error } = await supabase.rpc('create_security_deposit', {
        p_stay_id: stayId,
        p_expected_amount_paise: expectedAmountPaise,
        p_notes: notes,
      });

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async recordSecurityDepositReceipt({
      depositId,
      transactionDate,
      amountPaise,
      paymentMethodCode,
      reference,
      reason,
      idempotencyKey,
    }) {
      const { data, error } = await supabase.rpc(
        'record_security_deposit_receipt',
        {
          p_deposit_id: depositId,
          p_transaction_date: transactionDate,
          p_amount_paise: amountPaise,
          p_payment_method_code: paymentMethodCode,
          p_reference: reference,
          p_reason: reason,
          p_idempotency_key: idempotencyKey,
        }
      );

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async recordSecurityDepositDeduction({
      depositId,
      transactionDate,
      amountPaise,
      reason,
    }) {
      const { data, error } = await supabase.rpc(
        'record_security_deposit_deduction',
        {
          p_deposit_id: depositId,
          p_transaction_date: transactionDate,
          p_amount_paise: amountPaise,
          p_reason: reason,
        }
      );

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async recordSecurityDepositRefund({
      depositId,
      transactionDate,
      amountPaise,
      paymentMethodCode,
      reference,
      reason,
    }) {
      const { data, error } = await supabase.rpc(
        'record_security_deposit_refund',
        {
          p_deposit_id: depositId,
          p_transaction_date: transactionDate,
          p_amount_paise: amountPaise,
          p_payment_method_code: paymentMethodCode,
          p_reference: reference,
          p_reason: reason,
        }
      );

      return {
        data: typeof data === 'string' ? data : null,
        error,
      };
    },

    async reverseSecurityDepositTransaction({ transactionId, reversalReason }) {
      const { error } = await supabase.rpc(
        'reverse_security_deposit_transaction',
        {
          p_transaction_id: transactionId,
          p_reversal_reason: reversalReason,
        }
      );

      return { data: null, error };
    },

    async settleSecurityDeposit({ depositId, settlementNotes }) {
      const { error } = await supabase.rpc('settle_security_deposit', {
        p_deposit_id: depositId,
        p_settlement_notes: settlementNotes,
      });

      return { data: null, error };
    },
  };
}
