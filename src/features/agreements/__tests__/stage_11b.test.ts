/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import { AgreementProviderBase, useAgreements } from '../agreement-context-core';
import { createAgreementController } from '../agreement-controller';
import { classifyAndMapAgreementError } from '../errors';
import { fetchPropertyBillingHubData } from '../repository';
import type {
  AgreementDbClientLike,
  AgreementStayContextDbRow,
  AgreementStayValidationContext,
  AgreementTenantSummaryDbRow,
  CreateAgreementRpcPayload,
  InsertAgreementTermDbPayload,
  PreviewScheduleRpcRow,
  RentAgreementDbRow,
  RentAgreementTermDbRow,
  RentBillingPeriodDbRow,
  UpdateDraftAgreementDbPatch,
  UpdateDraftTermDbPatch,
} from '../types';
import {
  validateActivateDraftPreconditions,
  validateAddAgreementTermInput,
  validateCreateAgreementInput,
  validateEndAgreementInput,
  validateGenerateBillingPeriodsInput,
  validateUpdateDraftAgreementInput,
  validateUpdateDraftTermInput,
} from '../validation';
import { SupabaseConfigurationError } from '@/lib/supabase/types';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const STAY_ACTIVE = '44444444-4444-4444-8444-444444444441';
const STAY_VACATED = '44444444-4444-4444-8444-444444444442';
const STAY_TRANSFERRED = '44444444-4444-4444-8444-444444444443';
const STAY_NEW_AFTER_TRANSFER = '44444444-4444-4444-8444-444444444444';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const AGR_2 = '66666666-6666-4666-8666-666666666662';
const TERM_1 = '77777777-7777-4777-8777-777777777771';
const TERM_2 = '77777777-7777-4777-8777-777777777772';
const PERIOD_1 = '88888888-8888-4888-8888-888888888881';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeStay(
  overrides: Partial<AgreementStayContextDbRow> = {}
): AgreementStayContextDbRow {
  return {
    id: STAY_ACTIVE,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-10-01',
    check_out_date: null,
    status: 'active',
    ...overrides,
  };
}

function makeStayCtx(
  overrides: Partial<AgreementStayValidationContext> = {}
): AgreementStayValidationContext {
  return {
    id: STAY_ACTIVE,
    propertyId: PROP_1,
    tenantId: TENANT_1,
    status: 'active',
    checkInDate: '2026-10-01',
    checkOutDate: null,
    ...overrides,
  };
}

function makeTenant(
  overrides: Partial<AgreementTenantSummaryDbRow> = {}
): AgreementTenantSummaryDbRow {
  return {
    id: TENANT_1,
    property_id: PROP_1,
    full_name: 'Aarav Mehta',
    status: 'active',
    ...overrides,
  };
}

function makeAgreementRow(
  overrides: Partial<RentAgreementDbRow> = {}
): RentAgreementDbRow {
  return {
    id: AGR_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    stay_id: STAY_ACTIVE,
    agreement_number: 'AGR-001',
    billing_cycle: 'monthly',
    start_date: '2026-10-01',
    end_date: null,
    due_day: 5,
    status: 'active',
    notes: null,
    created_by: USER_OWNER,
    updated_by: USER_OWNER,
    created_at: '2026-10-01T10:00:00Z',
    updated_at: '2026-10-01T10:00:00Z',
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
    effective_from: '2026-10-01',
    rent_amount_paise: 850000,
    notes: null,
    created_by: USER_OWNER,
    created_at: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

function makeBillingPeriodRow(
  overrides: Partial<RentBillingPeriodDbRow> = {}
): RentBillingPeriodDbRow {
  return {
    id: PERIOD_1,
    property_id: PROP_1,
    agreement_id: AGR_1,
    stay_id: STAY_ACTIVE,
    tenant_id: TENANT_1,
    billing_cycle: 'monthly',
    period_start: '2026-10-01',
    period_end_exclusive: '2026-11-01',
    due_date: '2026-10-05',
    occupied_days: 31,
    denominator_days: 31,
    calculated_amount_paise: 850000,
    term_slices: [
      {
        term_id: TERM_1,
        effective_from: '2026-10-01',
        slice_start: '2026-10-01',
        slice_end_exclusive: '2026-11-01',
        days: 31,
        rent_amount_paise: 850000,
        exact_numerator_paise: 26350000,
      },
    ],
    status: 'calculated',
    created_by: USER_OWNER,
    created_at: '2026-10-01T10:01:00Z',
    ...overrides,
  };
}

function makePreviewRpcRow(
  overrides: Partial<PreviewScheduleRpcRow> = {}
): PreviewScheduleRpcRow {
  return {
    period_start: '2026-10-01',
    period_end_exclusive: '2026-11-01',
    due_date: '2026-10-05',
    occupied_days: 31,
    denominator_days: 31,
    calculated_amount_paise: 850000,
    term_slices: [
      {
        term_id: TERM_1,
        effective_from: '2026-10-01',
        slice_start: '2026-10-01',
        slice_end_exclusive: '2026-11-01',
        days: 31,
        rent_amount_paise: 850000,
        exact_numerator_paise: 26350000,
      },
    ],
    ...overrides,
  };
}

function createMockDbClient(seed?: {
  stays?: AgreementStayContextDbRow[];
  tenants?: AgreementTenantSummaryDbRow[];
  agreements?: RentAgreementDbRow[];
  terms?: RentAgreementTermDbRow[];
  periods?: RentBillingPeriodDbRow[];
}) {
  const stays = new Map<string, AgreementStayContextDbRow>(
    (seed?.stays ?? [makeStay()]).map((s) => [s.id, { ...s }])
  );
  const tenants = new Map<string, AgreementTenantSummaryDbRow>(
    (seed?.tenants ?? [makeTenant()]).map((t) => [t.id, { ...t }])
  );
  const agreements = new Map<string, RentAgreementDbRow>(
    (seed?.agreements ?? []).map((a) => [a.id, { ...a }])
  );
  const terms = new Map<string, RentAgreementTermDbRow>(
    (seed?.terms ?? []).map((t) => [t.id, { ...t }])
  );
  const periods = new Map<string, RentBillingPeriodDbRow>(
    (seed?.periods ?? []).map((p) => [p.id, { ...p }])
  );

  const calls = {
    createRentAgreement: [] as CreateAgreementRpcPayload[],
    updateDraftAgreement: [] as {
      propertyId: string;
      agreementId: string;
      patch: UpdateDraftAgreementDbPatch;
    }[],
    transitionAgreementStatus: [] as {
      propertyId: string;
      agreementId: string;
      expectedCurrentStatus: string;
      patch: { status: string; end_date?: string | null };
    }[],
    insertAgreementTerm: [] as InsertAgreementTermDbPayload[],
    updateDraftAgreementTerm: [] as {
      propertyId: string;
      agreementId: string;
      termId: string;
      patch: UpdateDraftTermDbPatch;
    }[],
    previewAgreementRentSchedule: [] as {
      agreementId: string;
      throughDateExclusive: string;
    }[],
    generateRentBillingPeriods: [] as {
      agreementId: string;
      throughDateExclusive: string;
    }[],
  };

  const client: AgreementDbClientLike = {
    async listAgreementsForTenant(propertyId, tenantId) {
      return {
        data: [...agreements.values()].filter(
          (a) => a.property_id === propertyId && a.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listAgreementsForStay(propertyId, stayId) {
      return {
        data: [...agreements.values()].filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async getAgreementById(propertyId, agreementId) {
      const found = agreements.get(agreementId);
      return {
        data: found && found.property_id === propertyId ? { ...found } : null,
        error: null,
      };
    },
    async listAgreementsForProperty(propertyId, { limit, offset }) {
      const list = [...agreements.values()]
        .filter((a) => a.property_id === propertyId)
        .slice(offset, offset + limit);
      return { data: list, error: null };
    },
    async listTermsForAgreementIds(propertyId, agreementIds) {
      const idSet = new Set(agreementIds);
      return {
        data: [...terms.values()].filter(
          (t) => t.property_id === propertyId && idSet.has(t.agreement_id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForAgreementIds(propertyId, agreementIds) {
      const idSet = new Set(agreementIds);
      return {
        data: [...periods.values()].filter(
          (p) => p.property_id === propertyId && idSet.has(p.agreement_id)
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      const found = stays.get(stayId);
      return {
        data: found && found.property_id === propertyId ? { ...found } : null,
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      const idSet = new Set(stayIds);
      return {
        data: [...stays.values()].filter(
          (s) => s.property_id === propertyId && idSet.has(s.id)
        ),
        error: null,
      };
    },
    async listActiveStaysForProperty(propertyId) {
      return {
        data: [...stays.values()].filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      const idSet = new Set(tenantIds);
      return {
        data: [...tenants.values()].filter(
          (t) => t.property_id === propertyId && idSet.has(t.id)
        ),
        error: null,
      };
    },
    async createRentAgreement(payload) {
      calls.createRentAgreement.push(payload);
      const stay = stays.get(payload.stayId);
      if (!stay) {
        return {
          data: null,
          error: { code: '23503', message: 'foreign key stay not found' },
        };
      }
      if (payload.activate && stay.status !== 'active') {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Active rent agreements require an active tenant stay.',
          },
        };
      }
      const createdId = AGR_1;
      agreements.set(
        createdId,
        makeAgreementRow({
          id: createdId,
          property_id: payload.propertyId,
          tenant_id: stay.tenant_id,
          stay_id: payload.stayId,
          agreement_number: payload.agreementNumber ?? 'AGR-2026-0001',
          billing_cycle: payload.billingCycle,
          start_date: payload.startDate,
          end_date: payload.endDate,
          due_day: payload.dueDay,
          status: payload.activate ? 'active' : 'draft',
          notes: payload.notes,
        })
      );
      terms.set(
        TERM_1,
        makeTermRow({
          id: TERM_1,
          property_id: payload.propertyId,
          agreement_id: createdId,
          effective_from: payload.startDate,
          rent_amount_paise: payload.rentAmountPaise,
          notes: payload.termNotes,
        })
      );
      return { data: createdId, error: null };
    },
    async updateDraftAgreement(propertyId, agreementId, patch) {
      calls.updateDraftAgreement.push({ propertyId, agreementId, patch });
      const existing = agreements.get(agreementId);
      if (
        !existing ||
        existing.property_id !== propertyId ||
        existing.status !== 'draft'
      ) {
        return {
          data: null,
          error: { code: 'PGRST116', message: '0 rows' },
        };
      }
      const updated: RentAgreementDbRow = {
        ...existing,
        ...patch,
        updated_at: '2026-10-02T10:00:00Z',
      };
      agreements.set(agreementId, updated);
      return { data: updated, error: null };
    },
    async transitionAgreementStatus(
      propertyId,
      agreementId,
      expectedCurrentStatus,
      patch
    ) {
      calls.transitionAgreementStatus.push({
        propertyId,
        agreementId,
        expectedCurrentStatus,
        patch,
      });
      const existing = agreements.get(agreementId);
      if (
        !existing ||
        existing.property_id !== propertyId ||
        existing.status !== expectedCurrentStatus
      ) {
        return {
          data: null,
          error: { code: 'PGRST116', message: '0 rows' },
        };
      }
      const updated: RentAgreementDbRow = {
        ...existing,
        status: patch.status,
        end_date:
          patch.end_date !== undefined ? patch.end_date : existing.end_date,
        updated_at: '2026-10-03T10:00:00Z',
      };
      agreements.set(agreementId, updated);
      return { data: updated, error: null };
    },
    async insertAgreementTerm(payload) {
      calls.insertAgreementTerm.push(payload);
      const agr = agreements.get(payload.agreementId);
      if (!agr || agr.property_id !== payload.propertyId) {
        return {
          data: null,
          error: { code: '23503', message: 'foreign key violation' },
        };
      }
      if (agr.status === 'ended' || agr.status === 'cancelled') {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Cannot add rent terms to an ended or cancelled agreement.',
          },
        };
      }
      const duplicate = [...terms.values()].some(
        (t) =>
          t.agreement_id === payload.agreementId &&
          t.effective_from === payload.effectiveFrom
      );
      if (duplicate) {
        return {
          data: null,
          error: {
            code: '23505',
            message: 'rent_agreement_terms_agreement_effective_uq',
          },
        };
      }
      const inserted = makeTermRow({
        id: TERM_2,
        property_id: payload.propertyId,
        agreement_id: payload.agreementId,
        effective_from: payload.effectiveFrom,
        rent_amount_paise: payload.rentAmountPaise,
        notes: payload.notes,
        created_by: payload.createdBy,
      });
      terms.set(TERM_2, inserted);
      return { data: inserted, error: null };
    },
    async updateDraftAgreementTerm(propertyId, agreementId, termId, patch) {
      calls.updateDraftAgreementTerm.push({
        propertyId,
        agreementId,
        termId,
        patch,
      });
      const agr = agreements.get(agreementId);
      const existing = terms.get(termId);
      if (
        !agr ||
        !existing ||
        existing.property_id !== propertyId ||
        existing.agreement_id !== agreementId
      ) {
        return { data: null, error: { code: 'PGRST116', message: '0 rows' } };
      }
      if (agr.status !== 'draft') {
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Rent terms cannot be modified once an agreement is active.',
          },
        };
      }
      const updated: RentAgreementTermDbRow = {
        ...existing,
        ...patch,
      };
      terms.set(termId, updated);
      return { data: updated, error: null };
    },
    async previewAgreementRentSchedule(agreementId, throughDateExclusive) {
      calls.previewAgreementRentSchedule.push({
        agreementId,
        throughDateExclusive,
      });
      return {
        data: [makePreviewRpcRow()],
        error: null,
      };
    },
    async generateRentBillingPeriods(agreementId, throughDateExclusive) {
      calls.generateRentBillingPeriods.push({
        agreementId,
        throughDateExclusive,
      });
      const agr = agreements.get(agreementId);
      if (!agr || (agr.status !== 'active' && agr.status !== 'ended')) {
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Billing periods can only be generated for active or ended agreements.',
          },
        };
      }
      periods.set(
        PERIOD_1,
        makeBillingPeriodRow({
          agreement_id: agreementId,
          property_id: agr.property_id,
          stay_id: agr.stay_id,
          tenant_id: agr.tenant_id,
        })
      );
      return { data: 1, error: null };
    },
  };

  return { client, calls, stays, agreements, terms, periods };
}

describe('Stage 11B — Rent Agreement & Billing Period Validation', () => {
  it('requires active stay and prevents creating a second draft/active agreement on the same stay', () => {
    const onVacated = validateCreateAgreementInput(
      {
        stayId: STAY_VACATED,
        billingCycle: 'monthly',
        startDate: '2026-10-01',
        dueDay: '5',
        rentRupeesInput: '8500',
        activate: true,
      },
      { stay: makeStayCtx({ id: STAY_VACATED, status: 'vacated' }) }
    );
    assert.equal(onVacated.isValid, false);

    const onDuplicate = validateCreateAgreementInput(
      {
        stayId: STAY_ACTIVE,
        billingCycle: 'monthly',
        startDate: '2026-10-01',
        dueDay: '5',
        rentRupeesInput: '8500',
        activate: false,
      },
      {
        stay: makeStayCtx(),
        existingStayAgreements: [
          {
            id: AGR_1,
            propertyId: PROP_1,
            tenantId: TENANT_1,
            stayId: STAY_ACTIVE,
            agreementNumber: 'AGR-001',
            billingCycle: 'monthly',
            startDate: '2026-10-01',
            endDate: null,
            dueDay: 5,
            status: 'active',
            notes: null,
            createdBy: USER_OWNER,
            updatedBy: USER_OWNER,
            createdAt: '2026-10-01T10:00:00Z',
            updatedAt: '2026-10-01T10:00:00Z',
          },
        ],
      }
    );
    assert.equal(onDuplicate.isValid, false);
    if (!onDuplicate.isValid) {
      assert.match(onDuplicate.summaryError, /already has an active/i);
    }
  });

  it('validates draft vs active header edits, term rules, end agreement, and billing period cutoffs', () => {
    const activeAgreement = {
      id: AGR_1,
      propertyId: PROP_1,
      tenantId: TENANT_1,
      stayId: STAY_ACTIVE,
      agreementNumber: 'AGR-001',
      billingCycle: 'monthly' as const,
      startDate: '2026-10-01',
      endDate: null,
      dueDay: 5,
      status: 'active' as const,
      notes: null,
      createdBy: USER_OWNER,
      updatedBy: USER_OWNER,
      createdAt: '2026-10-01T10:00:00Z',
      updatedAt: '2026-10-01T10:00:00Z',
    };

    assert.equal(
      validateUpdateDraftAgreementInput(
        {
          agreementId: AGR_1,
          billingCycle: 'monthly',
          startDate: '2026-10-01',
          dueDay: '5',
        },
        activeAgreement,
        [],
        makeStayCtx()
      ).isValid,
      false
    );

    assert.equal(
      validateUpdateDraftTermInput(
        {
          agreementId: AGR_1,
          termId: TERM_1,
          effectiveFrom: '2026-10-01',
          rentRupeesInput: '9000',
        },
        activeAgreement,
        []
      ).isValid,
      false
    );

    assert.equal(
      validateAddAgreementTermInput(
        {
          agreementId: AGR_1,
          effectiveFrom: '2026-09-25',
          rentRupeesInput: '9000',
        },
        activeAgreement,
        []
      ).isValid,
      false
    );

    assert.equal(
      validateActivateDraftPreconditions(null, makeStayCtx()).ok,
      false
    );
    assert.equal(
      validateEndAgreementInput(
        { agreementId: AGR_1, endDate: '2026-09-30' },
        activeAgreement,
        makeStayCtx()
      ).isValid,
      false
    );
    assert.equal(
      validateGenerateBillingPeriodsInput(
        { agreementId: AGR_1, throughDateExclusive: '2026-10-01' },
        activeAgreement
      ).isValid,
      false
    );
  });
});

describe('Stage 11B — Agreement Controller Workflows & Guards', () => {
  it('creates an active agreement via create_rent_agreement RPC and optionally generates billing periods', async () => {
    const mock = createMockDbClient();
    let onChangedCount = 0;
    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
      onAgreementsChanged: async () => {
        onChangedCount += 1;
      },
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadTenantAgreements(TENANT_1);
    const result = await controller.createAgreement({
      stayId: STAY_ACTIVE,
      billingCycle: 'monthly',
      startDate: '2026-10-01',
      dueDay: '5',
      rentRupeesInput: '8500.50',
      agreementNumber: '  AGR-101 ',
      activate: true,
      generatePeriodsThroughDate: '2026-11-01',
      notes: 'Standard room rent',
      termNotes: 'Opening rate',
    });

    assert.equal(result.ok, true);
    assert.equal(mock.calls.createRentAgreement.length, 1);
    assert.deepEqual(mock.calls.createRentAgreement[0], {
      propertyId: PROP_1,
      stayId: STAY_ACTIVE,
      billingCycle: 'monthly',
      startDate: '2026-10-01',
      rentAmountPaise: 850050,
      dueDay: 5,
      endDate: null,
      agreementNumber: 'AGR-101',
      activate: true,
      notes: 'Standard room rent',
      termNotes: 'Opening rate',
    });
    assert.equal(mock.calls.generateRentBillingPeriods.length, 1);
    if (result.ok) {
      assert.equal(result.data.generatedPeriodCount, 1);
      assert.equal(result.data.periodGenerationWarning, null);
      assert.equal(result.data.bundle.agreement.status, 'active');
      assert.equal(
        result.data.bundle.billingSummary.totalCalculatedPaise,
        850000
      );
    }
    assert.equal(onChangedCount, 1);
    assert.equal(controller.getSnapshot().tenantAgreements.bundles.length, 1);
  });

  it('keeps created agreement if initial optional billing period generation fails with a warning', async () => {
    const mock = createMockDbClient();
    mock.client.generateRentBillingPeriods = async () => ({
      data: null,
      error: { code: '40001', message: 'serialization failure' },
    });

    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const result = await controller.createAgreement({
      stayId: STAY_ACTIVE,
      billingCycle: 'monthly',
      startDate: '2026-10-01',
      dueDay: '5',
      rentRupeesInput: '8500',
      activate: true,
      generatePeriodsThroughDate: '2026-11-01',
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.generatedPeriodCount, null);
      assert.ok(result.data.periodGenerationWarning);
      assert.equal(result.data.bundle.agreement.status, 'active');
    }
  });

  it('supports draft edit, draft term update, activation, adding versioned terms, ending, and cancelling', async () => {
    const mock = createMockDbClient({
      stays: [makeStay()],
      agreements: [
        makeAgreementRow({
          id: AGR_1,
          status: 'draft',
          agreement_number: 'DRAFT-1',
        }),
        makeAgreementRow({
          id: AGR_2,
          stay_id: STAY_VACATED,
          status: 'draft',
          agreement_number: 'DRAFT-2',
        }),
      ],
      terms: [
        makeTermRow({ id: TERM_1, agreement_id: AGR_1 }),
        makeTermRow({ id: TERM_2, agreement_id: AGR_2 }),
      ],
    });

    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const editDraft = await controller.updateDraftAgreement({
      agreementId: AGR_1,
      agreementNumber: 'AGR-UPDATED',
      billingCycle: 'monthly',
      startDate: '2026-10-01',
      dueDay: '7',
      notes: 'Updated draft notes',
    });
    assert.equal(editDraft.ok, true);
    if (editDraft.ok) {
      assert.equal(editDraft.data.agreement.dueDay, 7);
    }

    const editDraftTerm = await controller.updateDraftTerm({
      agreementId: AGR_1,
      termId: TERM_1,
      effectiveFrom: '2026-10-01',
      rentRupeesInput: '9000',
      notes: 'Revised before activation',
    });
    assert.equal(editDraftTerm.ok, true);
    if (editDraftTerm.ok) {
      assert.equal(editDraftTerm.data.terms[0].rentAmountPaise, 900000);
    }

    // Cannot generate periods while still draft
    const genDraft = await controller.generateBillingPeriods({
      agreementId: AGR_1,
      throughDateExclusive: '2026-11-01',
    });
    assert.equal(genDraft.ok, false);
    if (!genDraft.ok) {
      assert.equal(genDraft.category, 'validation');
    }

    const activated = await controller.activateDraftAgreement(AGR_1);
    assert.equal(activated.ok, true);
    if (activated.ok) {
      assert.equal(activated.data.agreement.status, 'active');
    }

    // Editing draft term on active agreement is blocked
    const blockedEditAfterActive = await controller.updateDraftTerm({
      agreementId: AGR_1,
      termId: TERM_1,
      effectiveFrom: '2026-10-01',
      rentRupeesInput: '9500',
    });
    assert.equal(blockedEditAfterActive.ok, false);

    // Add versioned rent term on active agreement
    const addedTerm = await controller.addAgreementTerm({
      agreementId: AGR_1,
      effectiveFrom: '2026-11-15',
      rentRupeesInput: '9800',
      notes: 'Mid-stay revision',
    });
    assert.equal(addedTerm.ok, true);
    if (addedTerm.ok) {
      assert.equal(addedTerm.data.terms.length, 2);
      assert.equal(addedTerm.data.terms[1].rentAmountPaise, 980000);
    }

    // End active agreement + generate through end_date
    const ended = await controller.endAgreement({
      agreementId: AGR_1,
      endDate: '2026-12-01',
      generatePeriodsThroughDate: '2026-12-01',
    });
    assert.equal(ended.ok, true);
    if (ended.ok) {
      assert.equal(ended.data.bundle.agreement.status, 'ended');
      assert.equal(ended.data.bundle.agreement.endDate, '2026-12-01');
      assert.equal(ended.data.generatedPeriodCount, 1);
    }

    // Cancel AGR_2 draft
    const cancelled = await controller.cancelDraftAgreement(AGR_2);
    assert.equal(cancelled.ok, true);
    if (cancelled.ok) {
      assert.equal(cancelled.data.agreement.status, 'cancelled');
    }
  });

  it('does NOT blindly retry create_rent_agreement or generate_rent_billing_periods on ambiguous network timeout and reconciles safely', async () => {
    const mock = createMockDbClient();
    let createAttempts = 0;
    mock.client.createRentAgreement = async (payload) => {
      createAttempts += 1;
      // Simulate server committed before network response dropped
      mock.agreements.set(
        AGR_1,
        makeAgreementRow({
          id: AGR_1,
          property_id: payload.propertyId,
          tenant_id: TENANT_1,
          stay_id: payload.stayId,
          agreement_number: payload.agreementNumber,
          billing_cycle: payload.billingCycle,
          start_date: payload.startDate,
          end_date: payload.endDate,
          due_day: payload.dueDay,
          status: payload.activate ? 'active' : 'draft',
        })
      );
      mock.terms.set(
        TERM_1,
        makeTermRow({
          id: TERM_1,
          agreement_id: AGR_1,
          effective_from: payload.startDate,
          rent_amount_paise: payload.rentAmountPaise,
        })
      );
      throw { name: 'AbortError', message: 'Network request failed' };
    };

    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const createRes = await controller.createAgreement({
      stayId: STAY_ACTIVE,
      billingCycle: 'monthly',
      startDate: '2026-10-01',
      dueDay: '5',
      rentRupeesInput: '8500',
      agreementNumber: 'AGR-NET-1',
      activate: true,
    });

    assert.equal(createAttempts, 1);
    assert.equal(createRes.ok, true);
    if (createRes.ok) {
      assert.equal(createRes.reconciled, true);
      assert.equal(createRes.data.bundle.agreement.id, AGR_1);
    }

    // Now test ambiguous timeout on generateRentBillingPeriods when DB DID NOT commit
    let genAttempts = 0;
    mock.client.generateRentBillingPeriods = async () => {
      genAttempts += 1;
      throw { status: 504, message: 'Gateway timeout' };
    };

    const genRes = await controller.generateBillingPeriods({
      agreementId: AGR_1,
      throughDateExclusive: '2026-11-01',
    });

    assert.equal(genAttempts, 1);
    assert.equal(genRes.ok, false);
    if (!genRes.ok) {
      assert.equal(genRes.outcome, 'ambiguous');
      assert.equal(genRes.category, 'network');
    }

    // Now simulate server DID commit periods before timeout -> reconciles cleanly
    mock.client.generateRentBillingPeriods = async (agrId) => {
      genAttempts += 1;
      mock.periods.set(
        PERIOD_1,
        makeBillingPeriodRow({ agreement_id: agrId })
      );
      throw { status: 503, message: 'Service temporarily unavailable' };
    };

    const genReconciled = await controller.generateBillingPeriods({
      agreementId: AGR_1,
      throughDateExclusive: '2026-11-01',
    });

    assert.equal(genAttempts, 2);
    assert.equal(genReconciled.ok, true);
    if (genReconciled.ok) {
      assert.equal(genReconciled.reconciled, true);
      assert.equal(genReconciled.data.generatedCount, 1);
    }
  });

  it('enforces warden read-only access and archived-property write block on all mutations', async () => {
    const mock = createMockDbClient({
      agreements: [makeAgreementRow({ status: 'draft' })],
      terms: [makeTermRow()],
    });
    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    // Warden on active property can read but cannot write
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const wardenRead = await controller.loadTenantAgreements(TENANT_1);
    assert.equal(wardenRead.ok, true);
    const wardenHub = await controller.loadPropertyHub();
    assert.equal(wardenHub.ok, true);

    const wardenWriteOps = await Promise.all([
      controller.createAgreement({
        stayId: STAY_ACTIVE,
        billingCycle: 'monthly',
        startDate: '2026-10-01',
        dueDay: '5',
        rentRupeesInput: '8500',
        activate: true,
      }),
      controller.updateDraftAgreement({
        agreementId: AGR_1,
        billingCycle: 'monthly',
        startDate: '2026-10-01',
        dueDay: '5',
      }),
      controller.activateDraftAgreement(AGR_1),
      controller.cancelDraftAgreement(AGR_1),
      controller.endAgreement({ agreementId: AGR_1, endDate: '2026-11-01' }),
      controller.addAgreementTerm({
        agreementId: AGR_1,
        effectiveFrom: '2026-10-15',
        rentRupeesInput: '9000',
      }),
      controller.updateDraftTerm({
        agreementId: AGR_1,
        termId: TERM_1,
        effectiveFrom: '2026-10-01',
        rentRupeesInput: '9000',
      }),
      controller.generateBillingPeriods({
        agreementId: AGR_1,
        throughDateExclusive: '2026-11-01',
      }),
    ]);

    for (const res of wardenWriteOps) {
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.category, 'permission');
      }
    }

    // Owner on archived property is also blocked on writes
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    const archivedWrite = await controller.activateDraftAgreement(AGR_1);
    assert.equal(archivedWrite.ok, false);
    if (!archivedWrite.ok) {
      assert.equal(archivedWrite.category, 'permission');
    }

    assert.equal(mock.calls.createRentAgreement.length, 0);
    assert.equal(mock.calls.transitionAgreementStatus.length, 0);
  });

  it('prevents concurrent in-flight mutations via single-flight mutex and drops stale responses after property switch', async () => {
    const mock = createMockDbClient({
      agreements: [makeAgreementRow({ status: 'draft' })],
      terms: [makeTermRow()],
    });
    const deferredTransition = createDeferred<{
      data: RentAgreementDbRow | null;
      error: null;
    }>();
    mock.client.transitionAgreementStatus = () => deferredTransition.promise;

    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const firstPromise = controller.activateDraftAgreement(AGR_1);
    // Allow preflight getAgreement/getStay to complete before triggering concurrent call
    await new Promise((r) => setTimeout(r, 0));

    const secondRes = await controller.cancelDraftAgreement(AGR_1);
    assert.equal(secondRes.ok, false);
    if (!secondRes.ok) {
      assert.equal(secondRes.outcome, 'rejected_in_flight');
    }

    // Switch active property while first mutation is still pending
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    deferredTransition.resolve({
      data: makeAgreementRow({ id: AGR_1, status: 'active' }),
      error: null,
    });

    const staleFirst = await firstPromise;
    assert.equal(staleFirst.ok, false);
    assert.equal(controller.getSnapshot().mutation.propertyId, PROP_2);
    assert.equal(controller.getSnapshot().tenantAgreements.bundles.length, 0);
  });

  it('maps PGRST116 race conditions on status transition to stale_record and triggers safe refresh', async () => {
    const mock = createMockDbClient({
      agreements: [makeAgreementRow({ id: AGR_1, status: 'draft' })],
      terms: [makeTermRow()],
    });

    let transitionOverride = true;
    const origTransition = mock.client.transitionAgreementStatus;
    mock.client.transitionAgreementStatus = async (
      propertyId,
      agreementId,
      expectedStatus,
      patch
    ) => {
      if (transitionOverride) {
        // Simulate another session already activated AGR_1
        mock.agreements.set(
          AGR_1,
          makeAgreementRow({ id: AGR_1, status: 'active' })
        );
        return { data: null, error: { code: 'PGRST116', message: '0 rows' } };
      }
      return origTransition(propertyId, agreementId, expectedStatus, patch);
    };

    const controller = createAgreementController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadTenantAgreements(TENANT_1);
    assert.equal(
      controller.getSnapshot().tenantAgreements.bundles[0].agreement.status,
      'draft'
    );

    const raceRes = await controller.activateDraftAgreement(AGR_1);
    assert.equal(raceRes.ok, false);
    if (!raceRes.ok) {
      assert.equal(raceRes.category, 'stale_record');
    }
    // Safe refresh updated snapshot to active
    assert.equal(
      controller.getSnapshot().tenantAgreements.bundles[0].agreement.status,
      'active'
    );
    transitionOverride = false;
  });

  it('assembles Property Billing Hub data highlighting transferred stays without auto-cloned agreements and needsPeriodGeneration items', async () => {
    const mock = createMockDbClient({
      stays: [
        makeStay({
          id: STAY_TRANSFERRED,
          tenant_id: TENANT_1,
          status: 'transferred',
          check_in_date: '2026-09-01',
          check_out_date: '2026-10-15',
        }),
        makeStay({
          id: STAY_NEW_AFTER_TRANSFER,
          tenant_id: TENANT_1,
          previous_stay_id: STAY_TRANSFERRED,
          status: 'active',
          check_in_date: '2026-10-15',
          check_out_date: null,
        }),
        makeStay({
          id: STAY_ACTIVE,
          tenant_id: TENANT_2,
          status: 'active',
          check_in_date: '2026-10-01',
        }),
      ],
      tenants: [
        makeTenant({ id: TENANT_1, full_name: 'Aarav Mehta' }),
        makeTenant({ id: TENANT_2, full_name: 'Rohan Sharma' }),
      ],
      agreements: [
        makeAgreementRow({
          id: AGR_1,
          tenant_id: TENANT_2,
          stay_id: STAY_ACTIVE,
          status: 'active',
        }),
      ],
      terms: [makeTermRow({ agreement_id: AGR_1 })],
      periods: [],
    });

    const hub = await fetchPropertyBillingHubData(mock.client, PROP_1);
    assert.equal(hub.agreements.length, 1);
    assert.equal(hub.agreements[0].needsPeriodGeneration, true);
    assert.equal(hub.activeStaysWithoutAgreement.length, 1);
    assert.equal(
      hub.activeStaysWithoutAgreement[0].stayId,
      STAY_NEW_AFTER_TRANSFER
    );
    assert.equal(
      hub.activeStaysWithoutAgreement[0].previousStayId,
      STAY_TRANSFERRED
    );
  });

  it('handles Supabase configuration errors cleanly without crashing AgreementProviderBase', () => {
    const issue = {
      code: 'MISSING_SUPABASE_URL' as const,
      variable: 'EXPO_PUBLIC_SUPABASE_URL' as const,
      message: 'Missing URL',
    };
    const res = classifyAndMapAgreementError(
      new SupabaseConfigurationError('Not configured', [issue]),
      'load'
    );
    assert.equal(res.category, 'config');

    function Probe() {
      const ctx = useAgreements();
      return React.createElement(
        'span',
        null,
        `${ctx.hub.loadStatus}:${ctx.mutation.isMutating}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        AgreementProviderBase,
        {
          access: {
            userId: null,
            activePropertyId: null,
            activeRole: null,
            propertyStatus: null,
            isAccessResolving: false,
          },
          resolveClient: () => ({
            ok: false as const,
            error: new SupabaseConfigurationError('missing', [issue]),
            message: 'missing',
          }),
        },
        React.createElement(Probe)
      )
    );
    assert.match(html, /idle:false/);
  });

  it('static source invariants: Stage 11B introduces zero direct writes to billing/payment/deposit tables and zero unsafe casts', () => {
    const dirsToScan = [
      path.resolve(process.cwd(), 'src/features/financial'),
      path.resolve(process.cwd(), 'src/features/agreements'),
    ];
    const forbidden = [
      /\bas\s+unknown\b/,
      /\bas\s+any\b/,
      /@ts-(?:ignore|expect-error)/,
      /from\(['"](?:payments|payment_allocations|security_deposits|security_deposit_transactions|rent_billing_periods|rent_agreements|rent_agreement_terms|financial_audit_logs)['"]\)[\s\S]{0,160}\.(insert|update|upsert|delete)\(/,
    ];

    for (const dir of dirsToScan) {
      const stack = [dir];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, entry.name);
          if (entry.isDirectory()) {
            if (entry.name !== '__tests__') {
              stack.push(full);
            }
            continue;
          }
          if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) {
            continue;
          }
          const code = fs
            .readFileSync(full, 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/\/\/.*$/gm, '');
          for (const rule of forbidden) {
            assert.equal(
              rule.test(code),
              false,
              `Rule ${rule.source} violated in ${full}`
            );
          }
        }
      }
    }
  });
});
