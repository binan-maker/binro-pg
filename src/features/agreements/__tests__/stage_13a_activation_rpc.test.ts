/// <reference types="node" />
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

import type { TypedSupabaseClient } from '@/lib/supabase';

import { createAgreementController } from '../agreement-controller';
import type {
  AgreementStayContextDbRow,
  RentAgreementDbRow,
  RentAgreementTermDbRow,
} from '../types';

const require = createRequire(import.meta.url);

async function loadCreateAgreementDbClientFromSupabase() {
  const bunTest = require('bun:test') as {
    mock?: {
      module: (id: string, factory: () => Record<string, unknown>) => void;
    };
  };
  bunTest.mock?.module('react-native', () => ({
    AppState: {
      currentState: 'active',
      addEventListener: () => ({ remove() {} }),
    },
    Platform: {
      OS: 'android',
      select: (obj: Record<string, unknown>) => obj.android,
    },
  }));
  bunTest.mock?.module('expo-secure-store', () => ({
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItemAsync: async () => null,
    setItemAsync: async () => undefined,
    deleteItemAsync: async () => undefined,
  }));

  const mod = await import('../supabase-client-adapter');
  return mod.createAgreementDbClientFromSupabase;
}

const USER_OWNER = '11111111-1111-4111-8111-111111111111';
const PROP_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_1 = '22222222-2222-4222-8222-222222222222';
const STAY_1 = '33333333-3333-4333-8333-333333333333';
const BED_1 = '44444444-4444-4444-8444-444444444444';
const AGR_1 = '55555555-5555-4555-8555-555555555555';
const TERM_1 = '66666666-6666-4666-8666-666666666666';

function makeAgreementRow(
  overrides: Partial<RentAgreementDbRow> = {}
): RentAgreementDbRow {
  return {
    id: AGR_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    stay_id: STAY_1,
    agreement_number: 'AGR-STAGE13A',
    billing_cycle: 'monthly',
    start_date: '2026-12-01',
    end_date: null,
    due_day: 5,
    status: 'draft',
    notes: null,
    created_by: USER_OWNER,
    updated_by: USER_OWNER,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeTermRow(
  overrides: Partial<RentAgreementTermDbRow> = {}
): RentAgreementTermDbRow {
  return {
    id: TERM_1,
    property_id: PROP_1,
    agreement_id: AGR_1,
    effective_from: '2026-12-01',
    rent_amount_paise: 1200000,
    notes: null,
    created_by: USER_OWNER,
    created_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeStayRow(
  overrides: Partial<AgreementStayContextDbRow> = {}
): AgreementStayContextDbRow {
  return {
    id: STAY_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-12-01',
    check_out_date: null,
    status: 'active',
    ...overrides,
  };
}

interface RecordedRpcCall {
  fn: string;
  args: Record<string, unknown>;
}

interface RecordedTableUpdate {
  table: string;
  patch: Record<string, unknown>;
  filters: Record<string, unknown>;
}

function createSpySupabaseClient(options: {
  rpcResult: (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: unknown }>;
  tableUpdateResult?: () => Promise<{ data: unknown; error: unknown }>;
}) {
  const rpcCalls: RecordedRpcCall[] = [];
  const tableUpdates: RecordedTableUpdate[] = [];

  const stub = {
    rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      return {
        single: () => options.rpcResult(fn, args),
      };
    },
    from(table: string) {
      return {
        update(patch: Record<string, unknown>) {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            select() {
              return {
                single: () => {
                  tableUpdates.push({ table, patch, filters });
                  return (
                    options.tableUpdateResult?.() ??
                    Promise.resolve({ data: makeAgreementRow(), error: null })
                  );
                },
              };
            },
          };
          return builder;
        },
      };
    },
  };

  return {
    supabase: stub as unknown as TypedSupabaseClient,
    rpcCalls,
    tableUpdates,
  };
}

describe('Stage 13A — Lock-Ordered Agreement Activation RPC & Adapter Routing', () => {
  it('routes draft -> active, draft -> cancelled, and active -> ended through Stage 13A/13B RPCs with zero table updates', async () => {
    const createAgreementDbClientFromSupabase =
      await loadCreateAgreementDbClientFromSupabase();
    const activatedRow = makeAgreementRow({
      status: 'active',
      updated_at: '2026-12-02T00:00:00Z',
    });
    const cancelledRow = makeAgreementRow({ status: 'cancelled' });
    const endedRow = makeAgreementRow({
      status: 'ended',
      end_date: '2026-12-10',
    });

    const spy = createSpySupabaseClient({
      rpcResult: async (fn) => {
        if (fn === 'activate_rent_agreement') {
          return { data: activatedRow, error: null };
        }
        if (fn === 'cancel_draft_rent_agreement') {
          return { data: cancelledRow, error: null };
        }
        if (fn === 'end_rent_agreement') {
          return { data: endedRow, error: null };
        }
        return { data: null, error: { code: '42883', message: `Unexpected RPC: ${fn}` } };
      },
    });

    const client = createAgreementDbClientFromSupabase(spy.supabase);

    const activateRes = await client.transitionAgreementStatus(
      PROP_1,
      AGR_1,
      'draft',
      { status: 'active' }
    );
    assert.equal(activateRes.error, null);
    assert.equal(activateRes.data?.status, 'active');
    assert.equal(spy.rpcCalls.length, 1);
    assert.equal(spy.rpcCalls[0]?.fn, 'activate_rent_agreement');
    assert.deepEqual(spy.rpcCalls[0]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
    });
    assert.equal(spy.tableUpdates.length, 0);

    const cancelRes = await client.transitionAgreementStatus(
      PROP_1,
      AGR_1,
      'draft',
      { status: 'cancelled' }
    );
    assert.equal(cancelRes.error, null);
    assert.equal(cancelRes.data?.status, 'cancelled');
    assert.equal(spy.rpcCalls.length, 2);
    assert.equal(spy.rpcCalls[1]?.fn, 'cancel_draft_rent_agreement');
    assert.deepEqual(spy.rpcCalls[1]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
    });
    assert.equal(spy.tableUpdates.length, 0);

    const endRes = await client.transitionAgreementStatus(
      PROP_1,
      AGR_1,
      'active',
      { status: 'ended', end_date: '2026-12-10' }
    );
    assert.equal(endRes.error, null);
    assert.equal(endRes.data?.status, 'ended');
    assert.equal(spy.rpcCalls.length, 3);
    assert.equal(spy.rpcCalls[2]?.fn, 'end_rent_agreement');
    assert.deepEqual(spy.rpcCalls[2]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_end_date: '2026-12-10',
    });
    assert.equal(spy.tableUpdates.length, 0);

    const invalidRes = await client.transitionAgreementStatus(
      PROP_1,
      AGR_1,
      'active',
      { status: 'cancelled' }
    );
    assert.equal(invalidRes.data, null);
    assert.deepEqual(invalidRes.error, {
      code: '23514',
      message: 'Unsupported rent agreement transition',
    });
    assert.equal(spy.rpcCalls.length, 3);
    assert.equal(spy.tableUpdates.length, 0);
  });

  it('activates draft agreement via controller using RPC and surfaces permission, stay_conflict, and concurrent-checkout stale_record cleanly', async () => {
    const createAgreementDbClientFromSupabase =
      await loadCreateAgreementDbClientFromSupabase();
    let agreementState = makeAgreementRow({ status: 'draft' });
    let stayState = makeStayRow({ status: 'active', check_out_date: null });
    let rpcMode: 'success' | 'archived_42501' | 'vacated_23514' | 'concurrent_checkout_pgrst116' =
      'success';

    const spy = createSpySupabaseClient({
      rpcResult: async () => {
        if (rpcMode === 'archived_42501') {
          return {
            data: null,
            error: {
              code: '42501',
              message:
                'Only the owner of an active property may manage rent agreements',
            },
          };
        }
        if (rpcMode === 'vacated_23514') {
          return {
            data: null,
            error: {
              code: '23514',
              message: 'Active rent agreements require an active tenant stay',
            },
          };
        }
        if (rpcMode === 'concurrent_checkout_pgrst116') {
          agreementState = makeAgreementRow({ status: 'cancelled' });
          stayState = makeStayRow({
            status: 'vacated',
            check_out_date: '2026-12-05',
          });
          return {
            data: null,
            error: {
              code: 'PGRST116',
              message: 'Cannot coerce the result to a single JSON object',
            },
          };
        }
        agreementState = makeAgreementRow({ status: 'active' });
        return { data: agreementState, error: null };
      },
    });

    const adapter = createAgreementDbClientFromSupabase(spy.supabase);
    const termRow = makeTermRow();

    const controller = createAgreementController({
      resolveClient: () => ({
        ok: true,
        client: {
          ...adapter,
          async listAgreementsForTenant() {
            return { data: [agreementState], error: null };
          },
          async listAgreementsForStay() {
            return { data: [agreementState], error: null };
          },
          async getAgreementById() {
            return { data: agreementState, error: null };
          },
          async listAgreementsForProperty() {
            return { data: [agreementState], error: null };
          },
          async listTermsForAgreementIds() {
            return { data: [termRow], error: null };
          },
          async listBillingPeriodsForAgreementIds() {
            return { data: [], error: null };
          },
          async getStayById() {
            return { data: stayState, error: null };
          },
          async listStaysForIds() {
            return { data: [stayState], error: null };
          },
          async listActiveStaysForProperty() {
            return {
              data: stayState.status === 'active' ? [stayState] : [],
              error: null,
            };
          },
          async listTenantsByIds() {
            return {
              data: [
                {
                  id: TENANT_1,
                  property_id: PROP_1,
                  full_name: 'Aarav Sharma',
                  status: 'active',
                },
              ],
              error: null,
            };
          },
        },
      }),
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadTenantAgreements(TENANT_1);

    // 1. Concurrent property archival winning before RPC Tier 1 lock -> 42501 -> permission
    rpcMode = 'archived_42501';
    const archivedErr = await controller.activateDraftAgreement(AGR_1);
    assert.equal(archivedErr.ok, false);
    if (!archivedErr.ok) {
      assert.equal(archivedErr.category, 'permission');
    }

    // 2. Vacated stay check in RPC -> 23514 -> stay_conflict
    rpcMode = 'vacated_23514';
    const stayConflictErr = await controller.activateDraftAgreement(AGR_1);
    assert.equal(stayConflictErr.ok, false);
    if (!stayConflictErr.ok) {
      assert.equal(stayConflictErr.category, 'stay_conflict');
    }

    // 3. Concurrent checkout cancelling draft before Tier 8 lock -> PGRST116 -> stale_record + refresh
    rpcMode = 'concurrent_checkout_pgrst116';
    const raceErr = await controller.activateDraftAgreement(AGR_1);
    assert.equal(raceErr.ok, false);
    if (!raceErr.ok) {
      assert.equal(raceErr.category, 'stale_record');
    }
    assert.equal(
      controller.getSnapshot().tenantAgreements.bundles[0]?.agreement.status,
      'cancelled'
    );

    // 4. Clean draft -> active via RPC
    agreementState = makeAgreementRow({ status: 'draft' });
    stayState = makeStayRow({ status: 'active', check_out_date: null });
    rpcMode = 'success';
    await controller.loadTenantAgreements(TENANT_1);
    const okRes = await controller.activateDraftAgreement(AGR_1);
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.data.agreement.status, 'active');
    }
    assert.equal(spy.rpcCalls.length, 4);
    assert.equal(
      controller.getSnapshot().tenantAgreements.bundles[0]?.agreement.status,
      'active'
    );

    controller.dispose();
  });
});
