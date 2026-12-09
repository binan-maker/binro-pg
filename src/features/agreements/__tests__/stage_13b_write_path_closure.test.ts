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
const TERM_2 = '77777777-7777-4777-8777-777777777777';

function makeAgreementRow(
  overrides: Partial<RentAgreementDbRow> = {}
): RentAgreementDbRow {
  return {
    id: AGR_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    stay_id: STAY_1,
    agreement_number: 'AGR-13B-01',
    billing_cycle: 'monthly',
    start_date: '2026-12-01',
    end_date: '2027-05-01',
    due_day: 5,
    status: 'draft',
    notes: 'Draft header note',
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
    notes: 'Initial term note',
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

interface RecordedTableDml {
  table: string;
  op: 'insert' | 'update' | 'upsert' | 'delete';
}

function createStage13BSpyClient(
  onRpc: (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: unknown }>
) {
  const rpcCalls: RecordedRpcCall[] = [];
  const tableDmlCalls: RecordedTableDml[] = [];

  const stub = {
    rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      const promise = onRpc(fn, args);
      return {
        single: () => promise,
        then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
          onfulfilled?:
            | ((value: {
                data: unknown;
                error: unknown;
              }) => TResult1 | PromiseLike<TResult1>)
            | null,
          onrejected?:
            | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
            | null
        ) {
          return promise.then(
            onfulfilled ?? undefined,
            onrejected ?? undefined
          );
        },
      };
    },
    from(table: string) {
      const recordForbidden = (
        op: 'insert' | 'update' | 'upsert' | 'delete'
      ) => {
        tableDmlCalls.push({ table, op });
        const err = {
          code: '42501',
          message: `Direct ${op} on ${table} is forbidden`,
        };
        return {
          eq() {
            return this;
          },
          select() {
            return {
              single: async () => ({ data: null, error: err }),
            };
          },
          single: async () => ({ data: null, error: err }),
        };
      };

      return {
        insert: () => recordForbidden('insert'),
        update: () => recordForbidden('update'),
        upsert: () => recordForbidden('upsert'),
        delete: () => recordForbidden('delete'),
      };
    },
  };

  return {
    supabase: stub as unknown as TypedSupabaseClient,
    rpcCalls,
    tableDmlCalls,
  };
}

describe('Stage 13B — Agreement & Term Write-Path Closure (Adapter + Controller)', () => {
  it('routes all 7 agreement/term write operations strictly through RPCs with explicit clear flags and zero table DML', async () => {
    const createAgreementDbClientFromSupabase =
      await loadCreateAgreementDbClientFromSupabase();

    const spy = createStage13BSpyClient(async (fn) => {
      if (fn === 'create_rent_agreement') {
        return { data: AGR_1, error: null };
      }
      if (
        fn === 'update_draft_rent_agreement' ||
        fn === 'activate_rent_agreement' ||
        fn === 'cancel_draft_rent_agreement' ||
        fn === 'end_rent_agreement'
      ) {
        return { data: makeAgreementRow(), error: null };
      }
      if (
        fn === 'add_rent_agreement_term' ||
        fn === 'update_draft_rent_agreement_term'
      ) {
        return { data: makeTermRow(), error: null };
      }
      return { data: null, error: { code: '42883', message: fn } };
    });

    const client = createAgreementDbClientFromSupabase(spy.supabase);

    // 1. create_rent_agreement
    const createRes = await client.createRentAgreement({
      propertyId: PROP_1,
      stayId: STAY_1,
      billingCycle: 'monthly',
      startDate: '2026-12-01',
      rentAmountPaise: 1200000,
      dueDay: 5,
      endDate: null,
      agreementNumber: 'AGR-NEW',
      activate: false,
      notes: 'Draft note',
      termNotes: 'Base rent',
    });
    assert.equal(createRes.data, AGR_1);

    // 2. update_draft_rent_agreement — undefined preserves existing, null sets p_clear_* = true
    await client.updateDraftAgreement(PROP_1, AGR_1, {
      due_day: 8,
      end_date: null,
      notes: null,
    });
    assert.equal(spy.rpcCalls[1]?.fn, 'update_draft_rent_agreement');
    assert.deepEqual(spy.rpcCalls[1]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_billing_cycle: null,
      p_start_date: null,
      p_end_date: null,
      p_clear_end_date: true,
      p_due_day: 8,
      p_agreement_number: null,
      p_clear_agreement_number: false,
      p_notes: null,
      p_clear_notes: true,
    });

    // 2b. update_draft_rent_agreement — explicit non-null strings set p_clear_* = false
    await client.updateDraftAgreement(PROP_1, AGR_1, {
      agreement_number: 'AGR-REV-2',
      end_date: '2027-06-01',
      notes: 'Updated note',
    });
    assert.deepEqual(spy.rpcCalls[2]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_billing_cycle: null,
      p_start_date: null,
      p_end_date: '2027-06-01',
      p_clear_end_date: false,
      p_due_day: null,
      p_agreement_number: 'AGR-REV-2',
      p_clear_agreement_number: false,
      p_notes: 'Updated note',
      p_clear_notes: false,
    });

    // 3. activate_rent_agreement
    await client.transitionAgreementStatus(PROP_1, AGR_1, 'draft', {
      status: 'active',
    });
    assert.equal(spy.rpcCalls[3]?.fn, 'activate_rent_agreement');

    // 4. cancel_draft_rent_agreement
    await client.transitionAgreementStatus(PROP_1, AGR_1, 'draft', {
      status: 'cancelled',
    });
    assert.equal(spy.rpcCalls[4]?.fn, 'cancel_draft_rent_agreement');

    // 5. end_rent_agreement
    await client.transitionAgreementStatus(PROP_1, AGR_1, 'active', {
      status: 'ended',
      end_date: '2026-12-20',
    });
    assert.equal(spy.rpcCalls[5]?.fn, 'end_rent_agreement');
    assert.deepEqual(spy.rpcCalls[5]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_end_date: '2026-12-20',
    });

    // 6. add_rent_agreement_term
    await client.insertAgreementTerm({
      propertyId: PROP_1,
      agreementId: AGR_1,
      effectiveFrom: '2027-01-01',
      rentAmountPaise: 1300000,
      notes: 'Annual increment',
      createdBy: USER_OWNER,
    });
    assert.equal(spy.rpcCalls[6]?.fn, 'add_rent_agreement_term');
    assert.deepEqual(spy.rpcCalls[6]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_effective_from: '2027-01-01',
      p_rent_amount_paise: 1300000,
      p_notes: 'Annual increment',
    });

    // 7. update_draft_rent_agreement_term — null notes sets p_clear_notes = true, undefined preserves
    await client.updateDraftAgreementTerm(PROP_1, AGR_1, TERM_1, {
      rent_amount_paise: 1250000,
      notes: null,
    });
    assert.equal(spy.rpcCalls[7]?.fn, 'update_draft_rent_agreement_term');
    assert.deepEqual(spy.rpcCalls[7]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_term_id: TERM_1,
      p_effective_from: null,
      p_rent_amount_paise: 1250000,
      p_notes: null,
      p_clear_notes: true,
    });

    await client.updateDraftAgreementTerm(PROP_1, AGR_1, TERM_1, {
      effective_from: '2026-12-05',
    });
    assert.deepEqual(spy.rpcCalls[8]?.args, {
      p_property_id: PROP_1,
      p_agreement_id: AGR_1,
      p_term_id: TERM_1,
      p_effective_from: '2026-12-05',
      p_rent_amount_paise: null,
      p_notes: null,
      p_clear_notes: false,
    });

    // Unsupported status transitions return structured 23514 error without RPC or table DML
    const invalidTransition = await client.transitionAgreementStatus(
      PROP_1,
      AGR_1,
      'ended',
      { status: 'active' }
    );
    assert.equal(invalidTransition.data, null);
    assert.deepEqual(invalidTransition.error, {
      code: '23514',
      message: 'Unsupported rent agreement transition',
    });

    assert.equal(spy.rpcCalls.length, 9);
    assert.equal(spy.tableDmlCalls.length, 0);
  });

  it('executes updateDraftAgreement, updateDraftTerm, cancelDraftAgreement, endAgreement, and addAgreementTerm through controller with full error mapping and stale-record reconciliation', async () => {
    const createAgreementDbClientFromSupabase =
      await loadCreateAgreementDbClientFromSupabase();

    let agreementState = makeAgreementRow({ status: 'draft' });
    let termsState: RentAgreementTermDbRow[] = [makeTermRow()];
    let stayState = makeStayRow({ status: 'active', check_out_date: null });
    let injectedError: { code: string; message: string } | null = null;
    let onErrorMutateState: (() => void) | null = null;

    const spy = createStage13BSpyClient(async (fn, args) => {
      if (injectedError) {
        const err = injectedError;
        injectedError = null;
        if (onErrorMutateState) {
          onErrorMutateState();
          onErrorMutateState = null;
        }
        return { data: null, error: err };
      }

      if (fn === 'update_draft_rent_agreement') {
        agreementState = makeAgreementRow({
          ...agreementState,
          agreement_number:
            typeof args.p_agreement_number === 'string'
              ? args.p_agreement_number
              : args.p_clear_agreement_number
                ? null
                : agreementState.agreement_number,
          due_day:
            typeof args.p_due_day === 'number'
              ? args.p_due_day
              : agreementState.due_day,
          end_date:
            typeof args.p_end_date === 'string'
              ? args.p_end_date
              : args.p_clear_end_date
                ? null
                : agreementState.end_date,
          notes:
            typeof args.p_notes === 'string'
              ? args.p_notes
              : args.p_clear_notes
                ? null
                : agreementState.notes,
        });
        return { data: agreementState, error: null };
      }

      if (fn === 'update_draft_rent_agreement_term') {
        const updatedTerm = makeTermRow({
          ...termsState[0],
          rent_amount_paise:
            typeof args.p_rent_amount_paise === 'number'
              ? args.p_rent_amount_paise
              : termsState[0].rent_amount_paise,
          notes:
            typeof args.p_notes === 'string'
              ? args.p_notes
              : args.p_clear_notes
                ? null
                : termsState[0].notes,
        });
        termsState = [updatedTerm];
        return { data: updatedTerm, error: null };
      }

      if (fn === 'activate_rent_agreement') {
        agreementState = makeAgreementRow({ ...agreementState, status: 'active' });
        return { data: agreementState, error: null };
      }

      if (fn === 'cancel_draft_rent_agreement') {
        agreementState = makeAgreementRow({
          ...agreementState,
          status: 'cancelled',
        });
        return { data: agreementState, error: null };
      }

      if (fn === 'end_rent_agreement') {
        agreementState = makeAgreementRow({
          ...agreementState,
          status: 'ended',
          end_date:
            typeof args.p_end_date === 'string' ? args.p_end_date : null,
        });
        return { data: agreementState, error: null };
      }

      if (fn === 'add_rent_agreement_term') {
        const created = makeTermRow({
          id: TERM_2,
          effective_from: String(args.p_effective_from),
          rent_amount_paise: Number(args.p_rent_amount_paise),
          notes:
            typeof args.p_notes === 'string' ? args.p_notes : null,
        });
        termsState = [...termsState, created];
        return { data: created, error: null };
      }

      return { data: null, error: { code: '42883', message: fn } };
    });

    const adapter = createAgreementDbClientFromSupabase(spy.supabase);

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
            return { data: termsState, error: null };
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

    // 1. Update draft agreement header & clear nullable fields (endDate, agreementNumber, notes)
    const draftUpdateOk = await controller.updateDraftAgreement({
      agreementId: AGR_1,
      billingCycle: 'monthly',
      startDate: '2026-12-01',
      endDate: null,
      dueDay: '7',
      agreementNumber: null,
      notes: null,
    });
    assert.equal(draftUpdateOk.ok, true);
    if (draftUpdateOk.ok) {
      assert.equal(draftUpdateOk.data.agreement.dueDay, 7);
      assert.equal(draftUpdateOk.data.agreement.endDate, null);
      assert.equal(draftUpdateOk.data.agreement.agreementNumber, null);
      assert.equal(draftUpdateOk.data.agreement.notes, null);
    }

    // 2. Update draft term & clear notes
    const draftTermOk = await controller.updateDraftTerm({
      agreementId: AGR_1,
      termId: TERM_1,
      effectiveFrom: '2026-12-01',
      rentRupeesInput: '12500',
      notes: null,
    });
    assert.equal(draftTermOk.ok, true);
    if (draftTermOk.ok) {
      assert.equal(draftTermOk.data.terms[0]?.rentAmountPaise, 1250000);
      assert.equal(draftTermOk.data.terms[0]?.notes, null);
    }

    // 3. Concurrent archival on updateDraftAgreement -> 42501 -> permission
    injectedError = {
      code: '42501',
      message: 'Only the owner of an active property may manage rent agreements',
    };
    const archivedUpdateErr = await controller.updateDraftAgreement({
      agreementId: AGR_1,
      billingCycle: 'monthly',
      startDate: '2026-12-01',
      dueDay: '8',
    });
    assert.equal(archivedUpdateErr.ok, false);
    if (!archivedUpdateErr.ok) {
      assert.equal(archivedUpdateErr.category, 'permission');
    }

    // 4. Stale record on cancelDraftAgreement -> PGRST116 -> stale_record + state refresh
    injectedError = {
      code: 'PGRST116',
      message: 'Cannot coerce the result to a single JSON object',
    };
    onErrorMutateState = () => {
      agreementState = makeAgreementRow({ ...agreementState, status: 'active' });
    };
    const staleCancelErr = await controller.cancelDraftAgreement(AGR_1);
    assert.equal(staleCancelErr.ok, false);
    if (!staleCancelErr.ok) {
      assert.equal(staleCancelErr.category, 'stale_record');
    }
    assert.equal(
      controller.getSnapshot().tenantAgreements.bundles[0]?.agreement.status,
      'active'
    );

    // 5. Add versioned rent term on active agreement -> add_rent_agreement_term RPC
    const addTermOk = await controller.addAgreementTerm({
      agreementId: AGR_1,
      effectiveFrom: '2027-01-01',
      rentRupeesInput: '13500',
      notes: 'Q1 revision',
    });
    assert.equal(addTermOk.ok, true);
    if (addTermOk.ok) {
      assert.equal(addTermOk.data.terms.length, 2);
      assert.equal(addTermOk.data.terms[1]?.rentAmountPaise, 1350000);
    }

    // 6. Cross-property relationship error on addAgreementTerm -> 23503 -> relationship
    injectedError = {
      code: '23503',
      message: 'Target rent agreement does not belong to this property',
    };
    const relErr = await controller.addAgreementTerm({
      agreementId: AGR_1,
      effectiveFrom: '2027-02-01',
      rentRupeesInput: '14000',
    });
    assert.equal(relErr.ok, false);
    if (!relErr.ok) {
      assert.equal(relErr.category, 'relationship');
    }

    // 7. Database validation rejection on endAgreement (e.g. NULL / invalid end_date) -> 23514 -> validation
    injectedError = {
      code: '23514',
      message: 'Ending active agreement requires non-null end_date',
    };
    const endValidationErr = await controller.endAgreement({
      agreementId: AGR_1,
      endDate: '2026-12-25',
    });
    assert.equal(endValidationErr.ok, false);
    if (!endValidationErr.ok) {
      assert.equal(endValidationErr.category, 'validation');
    }

    // 8. End active agreement cleanly via end_rent_agreement RPC
    const endOk = await controller.endAgreement({
      agreementId: AGR_1,
      endDate: '2026-12-25',
    });
    assert.equal(endOk.ok, true);
    if (endOk.ok) {
      assert.equal(endOk.data.bundle.agreement.status, 'ended');
      assert.equal(endOk.data.bundle.agreement.endDate, '2026-12-25');
    }

    // 9. Draft cancellation success check on fresh draft agreement
    agreementState = makeAgreementRow({ status: 'draft' });
    await controller.loadTenantAgreements(TENANT_1);
    const cancelOk = await controller.cancelDraftAgreement(AGR_1);
    assert.equal(cancelOk.ok, true);
    if (cancelOk.ok) {
      assert.equal(cancelOk.data.agreement.status, 'cancelled');
    }

    assert.equal(spy.tableDmlCalls.length, 0);
    controller.dispose();
  });
});
