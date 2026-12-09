/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createAccessController } from '@/features/access/access-controller';
import {
  createPropertyInvalidationBus,
  type PropertyInvalidationEvent,
} from '@/features/access/property-invalidation';
import { fetchAuthorizedProperties } from '@/features/access/repository';
import {
  type AppRouteIdentifier,
  evaluateRouteNavigation,
} from '@/features/access/route-guards';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertiesQueryChain,
  PropertyAccessRow,
  PropertyMemberAccessRow,
  PropertyMembersQueryChain,
} from '@/features/access/types';
import { validateOwnerOnboardingForm } from '@/features/onboarding/validation';
import {
  SupabaseConfigurationError,
  type PropertyStatus,
} from '@/lib/supabase/types';

import { classifyAndMapSettingsError } from '../errors';
import { createOwnerProfileController } from '../profile-controller';
import { createPropertyManagementController } from '../property-controller';
import {
  buildArchiveBlockingReasons,
  checkPropertyArchiveEligibility,
  createAdditionalOwnedProperty,
  fetchOwnedArchivedProperties,
  fetchOwnedPropertyDetails,
  fetchOwnProfile,
  transitionOwnedPropertyStatus,
  updateOwnedPropertyDetails,
  updateOwnProfileFullName,
} from '../repository';
import type {
  IdOnlyRowRaw,
  ProfileRowRaw,
  PropertyCreateColumnsInsert,
  PropertyEditableColumnsUpdate,
  PropertyRowRaw,
  SettingsDataAdapter,
  SettingsQueryErrorLike,
  SettingsQueryResponse,
} from '../types';
import {
  formatPropertyAddressSummary,
  propertyRecordToFormInput,
  validateAdditionalPropertyForm,
  validateOwnerProfileFullName,
  validatePropertyEditForm,
} from '../validation';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeProfileRow(overrides?: Partial<ProfileRowRaw>): ProfileRowRaw {
  return {
    id: 'owner-1',
    full_name: 'Aarav Sharma',
    phone_e164: '+919876543210',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function makePropertyRow(overrides?: Partial<PropertyRowRaw>): PropertyRowRaw {
  return {
    id: 'prop-1',
    owner_user_id: 'owner-1',
    name: 'BinRo Residency Koramangala',
    address_line: '42 80 Feet Road',
    locality: 'Koramangala 4th Block',
    city: 'Bengaluru',
    state: 'Karnataka',
    postal_code: '560034',
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    currency_code: 'INR',
    status: 'active',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function createInMemorySettingsAdapter(initial?: {
  profiles?: ProfileRowRaw[];
  properties?: PropertyRowRaw[];
  activeStaysByProperty?: Record<string, string[]>;
  activeAgreementsByProperty?: Record<string, string[]>;
  openDepositsByProperty?: Record<string, string[]>;
  overrides?: Partial<SettingsDataAdapter>;
}) {
  const profiles = new Map<string, ProfileRowRaw>();
  for (const row of initial?.profiles ?? [makeProfileRow()]) {
    profiles.set(row.id, { ...row });
  }

  const properties = new Map<string, PropertyRowRaw>();
  for (const row of initial?.properties ?? [makePropertyRow()]) {
    properties.set(row.id, { ...row });
  }

  const activeStays = new Map<string, string[]>(
    Object.entries(initial?.activeStaysByProperty ?? {})
  );
  const activeAgreements = new Map<string, string[]>(
    Object.entries(initial?.activeAgreementsByProperty ?? {})
  );
  const openDeposits = new Map<string, string[]>(
    Object.entries(initial?.openDepositsByProperty ?? {})
  );

  const recordedDetailUpdates: {
    ownerUserId: string;
    propertyId: string;
    values: PropertyEditableColumnsUpdate;
  }[] = [];
  const recordedInserts: PropertyCreateColumnsInsert[] = [];
  const recordedStatusTransitions: {
    ownerUserId: string;
    propertyId: string;
    expected: PropertyStatus;
    next: PropertyStatus;
  }[] = [];

  let insertSeq = 0;

  const baseAdapter: SettingsDataAdapter = {
    async selectOwnProfile(userId) {
      const row = profiles.get(userId);
      return { data: row ? [{ ...row }] : [], error: null };
    },
    async updateOwnProfileFullName(userId, fullName) {
      const existing = profiles.get(userId);
      if (!existing) {
        return { data: [], error: null };
      }
      const next: ProfileRowRaw = {
        ...existing,
        full_name: fullName,
        updated_at: '2026-12-07T12:00:00.000Z',
      };
      profiles.set(userId, next);
      return { data: [{ ...next }], error: null };
    },
    async selectOwnedPropertyById(ownerUserId, propertyId) {
      const row = properties.get(propertyId);
      if (!row || row.owner_user_id !== ownerUserId) {
        return { data: [], error: null };
      }
      return { data: [{ ...row }], error: null };
    },
    async selectOwnedArchivedProperties(ownerUserId) {
      const rows = Array.from(properties.values())
        .filter(
          (row) => row.owner_user_id === ownerUserId && row.status === 'archived'
        )
        .map((row) => ({ ...row }));
      return { data: rows, error: null };
    },
    async updateOwnedPropertyDetails(ownerUserId, propertyId, values) {
      recordedDetailUpdates.push({
        ownerUserId,
        propertyId,
        values: { ...values },
      });
      const existing = properties.get(propertyId);
      if (!existing || existing.owner_user_id !== ownerUserId) {
        return { data: [], error: null };
      }
      const next: PropertyRowRaw = {
        ...existing,
        name: values.name,
        address_line: values.address_line,
        locality: values.locality,
        city: values.city,
        state: values.state,
        postal_code: values.postal_code,
        updated_at: '2026-12-07T12:05:00.000Z',
      };
      properties.set(propertyId, next);
      return { data: [{ ...next }], error: null };
    },
    async insertOwnedProperty(values) {
      recordedInserts.push({ ...values });
      insertSeq += 1;
      const created: PropertyRowRaw = {
        id: `prop-new-${insertSeq}`,
        owner_user_id: values.owner_user_id,
        name: values.name,
        address_line: values.address_line,
        locality: values.locality,
        city: values.city,
        state: values.state,
        postal_code: values.postal_code,
        country_code: values.country_code,
        timezone: values.timezone,
        currency_code: values.currency_code,
        status: values.status,
        created_at: `2026-12-07T12:10:0${insertSeq}.000Z`,
        updated_at: `2026-12-07T12:10:0${insertSeq}.000Z`,
      };
      properties.set(created.id, created);
      return { data: [{ ...created }], error: null };
    },
    async updateOwnedPropertyStatus(
      ownerUserId,
      propertyId,
      expectedCurrentStatus,
      nextStatus
    ) {
      recordedStatusTransitions.push({
        ownerUserId,
        propertyId,
        expected: expectedCurrentStatus,
        next: nextStatus,
      });
      const existing = properties.get(propertyId);
      if (
        !existing ||
        existing.owner_user_id !== ownerUserId ||
        existing.status !== expectedCurrentStatus
      ) {
        return { data: [], error: null };
      }
      const next: PropertyRowRaw = {
        ...existing,
        status: nextStatus,
        updated_at: '2026-12-07T12:15:00.000Z',
      };
      properties.set(propertyId, next);
      return { data: [{ ...next }], error: null };
    },
    async selectActiveStayIds(propertyId) {
      const ids: IdOnlyRowRaw[] = (activeStays.get(propertyId) ?? []).map(
        (id) => ({ id })
      );
      return { data: ids, error: null };
    },
    async selectActiveAgreementIds(propertyId) {
      const ids: IdOnlyRowRaw[] = (activeAgreements.get(propertyId) ?? []).map(
        (id) => ({ id })
      );
      return { data: ids, error: null };
    },
    async selectOpenDepositIds(propertyId) {
      const ids: IdOnlyRowRaw[] = (openDeposits.get(propertyId) ?? []).map(
        (id) => ({ id })
      );
      return { data: ids, error: null };
    },
  };

  const adapter: SettingsDataAdapter = {
    ...baseAdapter,
    ...(initial?.overrides ?? {}),
  };

  return {
    adapter,
    profiles,
    properties,
    activeStays,
    activeAgreements,
    openDeposits,
    recordedDetailUpdates,
    recordedInserts,
    recordedStatusTransitions,
  };
}

function createMockAccessClient(options: {
  getProperties: () => PropertyRowRaw[];
  getMemberships?: () => PropertyMemberAccessRow[];
  delayPropertiesQuery?: (
    filter: { ownerUserId?: string; ids?: readonly string[] }
  ) => Promise<AccessQueryResponse<PropertyAccessRow>> | null;
}): AccessQueryClientLike {
  function toAccessRow(row: PropertyRowRaw): PropertyAccessRow {
    return {
      id: row.id,
      owner_user_id: row.owner_user_id,
      name: row.name,
      city: row.city,
      state: row.state,
      status: row.status,
      currency_code: row.currency_code,
      created_at: row.created_at,
    };
  }

  function makePropertiesChain(): PropertiesQueryChain {
    let ownerFilter: string | undefined;
    let idFilter: string | undefined;
    let inIds: readonly string[] | undefined;
    let inOwners: readonly string[] | undefined;

    const execute = async (): Promise<AccessQueryResponse<PropertyAccessRow>> => {
      if (options.delayPropertiesQuery) {
        const delayed = options.delayPropertiesQuery({
          ownerUserId: ownerFilter,
          ids: inIds,
        });
        if (delayed) {
          return delayed;
        }
      }
      const rows = options
        .getProperties()
        .filter((row) => {
          if (ownerFilter && row.owner_user_id !== ownerFilter) return false;
          if (idFilter && row.id !== idFilter) return false;
          if (inIds && !inIds.includes(row.id)) return false;
          if (
            inOwners &&
            (row.owner_user_id === null || !inOwners.includes(row.owner_user_id))
          ) {
            return false;
          }
          return true;
        })
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(toAccessRow);
      return { data: rows, error: null };
    };

    const chain: PropertiesQueryChain = {
      select() {
        return chain;
      },
      eq(column, value) {
        if (column === 'owner_user_id') ownerFilter = value;
        if (column === 'id') idFilter = value;
        return chain;
      },
      in(column, values) {
        if (column === 'id') inIds = values;
        if (column === 'owner_user_id') inOwners = values;
        return chain;
      },
      order() {
        return Object.assign(chain, {
          then<TResult1 = AccessQueryResponse<PropertyAccessRow>, TResult2 = never>(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null
          ) {
            return execute().then(onfulfilled, onrejected);
          },
        });
      },
    };
    return chain;
  }

  function makeMembersChain(): PropertyMembersQueryChain {
    let userFilter: string | undefined;
    let propFilter: string | undefined;
    let idFilter: string | undefined;

    const execute = async (): Promise<
      AccessQueryResponse<PropertyMemberAccessRow>
    > => {
      const rows = (options.getMemberships?.() ?? []).filter((row) => {
        if (userFilter && row.user_id !== userFilter) return false;
        if (propFilter && row.property_id !== propFilter) return false;
        if (idFilter && row.id !== idFilter) return false;
        return true;
      });
      return { data: rows, error: null };
    };

    const chain: PropertyMembersQueryChain = {
      select() {
        return chain;
      },
      eq(column, value) {
        if (column === 'user_id') userFilter = value;
        if (column === 'property_id') propFilter = value;
        if (column === 'id') idFilter = value;
        return chain;
      },
      order() {
        return Object.assign(chain, {
          then<
            TResult1 = AccessQueryResponse<PropertyMemberAccessRow>,
            TResult2 = never,
          >(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyMemberAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null
          ) {
            return execute().then(onfulfilled, onrejected);
          },
        });
      },
    };
    return chain;
  }

  function from(table: 'properties'): PropertiesQueryChain;
  function from(table: 'property_members'): PropertyMembersQueryChain;
  function from(
    table: 'properties' | 'property_members'
  ): PropertiesQueryChain | PropertyMembersQueryChain {
    if (table === 'properties') {
      return makePropertiesChain();
    }
    return makeMembersChain();
  }

  return { from };
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('Stage 12 Phase 6 — Validation & Error Classification', () => {
  it('validates owner full name (trims/collapses spaces, rejects empty, short, long, control chars)', () => {
    const valid = validateOwnerProfileFullName('   Priya   Nair  ');
    assert.equal(valid.isValid, true);
    if (valid.isValid) {
      assert.equal(valid.fullName, 'Priya Nair');
    }

    assert.equal(validateOwnerProfileFullName('').isValid, false);
    assert.equal(validateOwnerProfileFullName('    ').isValid, false);
    assert.equal(validateOwnerProfileFullName('A').isValid, false);
    assert.equal(validateOwnerProfileFullName('A'.repeat(121)).isValid, false);
    assert.equal(validateOwnerProfileFullName('Priya\nNair').isValid, false);
    assert.equal(validateOwnerProfileFullName('Priya\u0000Nair').isValid, false);
    assert.equal(validateOwnerProfileFullName('Priya\u007FNair').isValid, false);
  });

  it('validates property editing with required name, optional address fields, and flexible postal codes', () => {
    const minimal = validatePropertyEditForm({
      propertyName: '  Green   Heights PG ',
      addressLine: '',
      locality: '   ',
      city: '',
      state: '',
      postalCode: '',
    });
    assert.equal(minimal.isValid, true);
    if (minimal.isValid) {
      assert.equal(minimal.payload.name, 'Green Heights PG');
      assert.equal(minimal.payload.addressLine, null);
      assert.equal(minimal.payload.locality, null);
      assert.equal(minimal.payload.city, null);
      assert.equal(minimal.payload.state, null);
      assert.equal(minimal.payload.postalCode, null);
    }

    const postalExamples = ['560029', 'SW1A 1AA', '94107-1234', 'K1A 0B1'];
    for (const code of postalExamples) {
      const result = validatePropertyEditForm({
        propertyName: 'Green Heights PG',
        addressLine: '10 Main St',
        locality: '',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: code,
      });
      assert.equal(result.isValid, true, `Expected postal code "${code}" valid`);
    }

    const badPostal = ['12', '560@29', '-560029', 'A'.repeat(21)];
    for (const code of badPostal) {
      const result = validatePropertyEditForm({
        propertyName: 'Green Heights PG',
        addressLine: '',
        locality: '',
        city: '',
        state: '',
        postalCode: code,
      });
      assert.equal(result.isValid, false, `Expected postal code "${code}" invalid`);
      if (!result.isValid) {
        assert.ok(result.errors.postalCode);
      }
    }

    const missingName = validatePropertyEditForm({
      propertyName: '  ',
      addressLine: '10 Main St',
      locality: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560029',
    });
    assert.equal(missingName.isValid, false);
    if (!missingName.isValid) {
      assert.ok(missingName.errors.propertyName);
    }
  });

  it('validates additional property creation and preserves strict Indian PIN on first-property onboarding', () => {
    const missingRequired = validateAdditionalPropertyForm({
      propertyName: 'Annex PG',
      addressLine: '',
      locality: '',
      city: '',
      state: '',
      postalCode: '',
    });
    assert.equal(missingRequired.isValid, false);
    if (!missingRequired.isValid) {
      assert.ok(missingRequired.errors.addressLine);
      assert.ok(missingRequired.errors.city);
      assert.ok(missingRequired.errors.state);
      assert.ok(missingRequired.errors.postalCode);
    }

    const validUkPostal = validateAdditionalPropertyForm({
      propertyName: 'Annex PG',
      addressLine: '221B Baker Street',
      locality: '',
      city: 'London',
      state: 'Greater London',
      postalCode: 'NW1 6XE',
    });
    assert.equal(validUkPostal.isValid, true);

    // First-property onboarding MUST still enforce Indian 6-digit PIN format.
    const onboardingRejectsUk = validateOwnerOnboardingForm({
      fullName: 'Aarav Sharma',
      propertyName: 'First PG',
      addressLine: '12 MG Road',
      locality: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: 'NW1 6XE',
    });
    assert.equal(onboardingRejectsUk.isValid, false);
    if (!onboardingRejectsUk.isValid) {
      assert.ok(onboardingRejectsUk.errors.postalCode);
    }

    const onboardingAcceptsPin = validateOwnerOnboardingForm({
      fullName: 'Aarav Sharma',
      propertyName: 'First PG',
      addressLine: '12 MG Road',
      locality: 'Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
    });
    assert.equal(onboardingAcceptsPin.isValid, true);
  });

  it('maps property rows to form input and address summary cleanly', () => {
    const rec = {
      id: 'p1',
      ownerUserId: 'o1',
      name: 'Alpha PG',
      addressLine: '12 Cross',
      locality: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      countryCode: 'IN',
      timezone: 'Asia/Kolkata',
      currencyCode: 'INR',
      status: 'active' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const input = propertyRecordToFormInput(rec);
    assert.equal(input.locality, '');
    assert.equal(input.propertyName, 'Alpha PG');
    assert.equal(
      formatPropertyAddressSummary(rec),
      '12 Cross, Bengaluru, Karnataka, 560001'
    );

    const emptyAddress = {
      ...rec,
      addressLine: null,
      city: null,
      state: null,
      postalCode: null,
    };
    assert.equal(
      formatPropertyAddressSummary(emptyAddress),
      'Address not added yet'
    );
  });

  it('classifies config, permission, auth, and ambiguous mutation transport errors', () => {
    const configErr = classifyAndMapSettingsError(
      new SupabaseConfigurationError('Missing env', []),
      { isMutation: true }
    );
    assert.equal(configErr.category, 'config');
    assert.equal(configErr.isAmbiguous, false);

    const permErr = classifyAndMapSettingsError(
      { code: '42501', message: 'permission denied' },
      { isMutation: true }
    );
    assert.equal(permErr.category, 'permission');
    assert.equal(permErr.isAmbiguous, false);

    const timeoutMutation = classifyAndMapSettingsError(
      new Error('Network request timed out'),
      { isMutation: true }
    );
    assert.equal(timeoutMutation.category, 'network');
    assert.equal(timeoutMutation.isAmbiguous, true);

    const timeoutRead = classifyAndMapSettingsError(
      new Error('Network request timed out'),
      { isMutation: false }
    );
    assert.equal(timeoutRead.category, 'network');
    assert.equal(timeoutRead.isAmbiguous, false);
  });
});

describe('Stage 12 Phase 6 — Owner Profile Management', () => {
  it('loads own profile, saves trimmed name, preserves phone/createdAt, and invokes onProfileUpdated', async () => {
    const store = createInMemorySettingsAdapter();
    const updatedNames: string[] = [];

    const controller = createOwnerProfileController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
      onProfileUpdated: (profile) => {
        updatedNames.push(profile.fullName ?? '');
      },
      nowIso: () => '2026-12-07T12:00:00.000Z',
    });

    controller.setUser('owner-1');
    await flushMicrotasks();

    assert.equal(controller.getSnapshot().loadStatus, 'loaded');
    assert.equal(controller.getSnapshot().profile?.fullName, 'Aarav Sharma');
    assert.equal(controller.getSnapshot().profile?.phoneE164, '+919876543210');

    const outcome = await controller.saveFullName('  Rohan   Verma  ');
    assert.equal(outcome.ok, true);
    assert.equal(controller.getSnapshot().profile?.fullName, 'Rohan Verma');
    assert.equal(controller.getSnapshot().profile?.phoneE164, '+919876543210');
    assert.equal(
      controller.getSnapshot().profile?.createdAt,
      '2026-01-01T00:00:00.000Z'
    );
    assert.equal(controller.getSnapshot().feedback?.tone, 'success');
    assert.deepEqual(updatedNames, ['Rohan Verma']);

    controller.dispose();
  });

  it('rejects invalid names, prevents optimistic false success on server failure, and blocks duplicate submits', async () => {
    const deferredSave = createDeferred<SettingsQueryResponse<ProfileRowRaw>>();
    let saveCalls = 0;

    const store = createInMemorySettingsAdapter({
      overrides: {
        updateOwnProfileFullName: async () => {
          saveCalls += 1;
          return deferredSave.promise;
        },
      },
    });

    const controller = createOwnerProfileController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });
    controller.setUser('owner-1');
    await flushMicrotasks();

    const invalid = await controller.saveFullName('   ');
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.category, 'validation');
    }
    assert.equal(saveCalls, 0);

    const first = controller.saveFullName('Kiran Rao');
    const duplicate = await controller.saveFullName('Kiran Rao');
    assert.equal(duplicate.ok, false);
    assert.equal(saveCalls, 1);

    // Must not optimistically overwrite displayed fullName while saving.
    assert.equal(controller.getSnapshot().profile?.fullName, 'Aarav Sharma');

    const timeoutErr: SettingsQueryErrorLike = {
      status: 504,
      message: 'Gateway timeout',
    };
    deferredSave.resolve({ data: null, error: timeoutErr });
    const firstResult = await first;
    assert.equal(firstResult.ok, false);
    if (!firstResult.ok) {
      assert.equal(firstResult.isAmbiguous, true);
    }
    // Original name preserved after failed save!
    assert.equal(controller.getSnapshot().profile?.fullName, 'Aarav Sharma');
    assert.equal(controller.getSnapshot().feedback?.tone, 'warning');
    assert.equal(controller.getSnapshot().feedback?.isAmbiguous, true);

    controller.dispose();
  });

  it('discards stale profile load and save responses after account switch or sign-out', async () => {
    const owner1Load = createDeferred<SettingsQueryResponse<ProfileRowRaw>>();
    const owner2Load = createDeferred<SettingsQueryResponse<ProfileRowRaw>>();

    const store = createInMemorySettingsAdapter({
      overrides: {
        selectOwnProfile: async (userId) => {
          if (userId === 'owner-1') return owner1Load.promise;
          return owner2Load.promise;
        },
      },
    });

    const controller = createOwnerProfileController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });

    controller.setUser('owner-1');
    controller.setUser('owner-2');

    owner2Load.resolve({
      data: [makeProfileRow({ id: 'owner-2', full_name: 'Meera Iyer' })],
      error: null,
    });
    await flushMicrotasks();
    assert.equal(controller.getSnapshot().profile?.fullName, 'Meera Iyer');

    // Late owner-1 response MUST be ignored.
    owner1Load.resolve({
      data: [makeProfileRow({ id: 'owner-1', full_name: 'Stale Owner 1' })],
      error: null,
    });
    await flushMicrotasks();
    assert.equal(controller.getSnapshot().userId, 'owner-2');
    assert.equal(controller.getSnapshot().profile?.fullName, 'Meera Iyer');

    // Sign-out clears profile snapshot cleanly.
    controller.setUser(null);
    assert.equal(controller.getSnapshot().profile, null);
    assert.equal(controller.getSnapshot().loadStatus, 'idle');

    // Repository sanity check: refuses mismatched returned row ID.
    const mismatchAdapter = createInMemorySettingsAdapter({
      overrides: {
        selectOwnProfile: async () => ({
          data: [makeProfileRow({ id: 'other-user' })],
          error: null,
        }),
        updateOwnProfileFullName: async () => ({
          data: [makeProfileRow({ id: 'other-user' })],
          error: null,
        }),
      },
    }).adapter;
    assert.equal(await fetchOwnProfile(mismatchAdapter, 'owner-1'), null);
    await assert.rejects(() =>
      updateOwnProfileFullName(mismatchAdapter, 'owner-1', 'Test Name')
    );

    controller.dispose();
  });
});

describe('Stage 12 Phase 6 — Property Details Editing', () => {
  it('loads and updates ONLY editable columns, preserves currency/timezone/owner, refreshes access & publishes invalidation', async () => {
    const store = createInMemorySettingsAdapter();
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => events.push(event));

    const accessRefreshes: {
      forceFresh?: boolean;
      preferredPropertyId?: string | null;
    }[] = [];

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
      invalidationBus: bus,
      refreshAccess: async (opts) => {
        accessRefreshes.push(opts ?? {});
      },
    });

    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
      loadCurrentProperty: true,
    });
    await flushMicrotasks();

    assert.equal(controller.getSnapshot().detailLoadStatus, 'loaded');
    assert.equal(
      controller.getSnapshot().currentProperty?.name,
      'BinRo Residency Koramangala'
    );

    const outcome = await controller.updatePropertyDetails('prop-1', {
      propertyName: '  BinRo   Residency Prime  ',
      addressLine: '99 Inner Ring Road',
      locality: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560047',
    });

    assert.equal(outcome.ok, true);
    assert.equal(store.recordedDetailUpdates.length, 1);

    const sentKeys = Object.keys(store.recordedDetailUpdates[0].values).sort();
    assert.deepEqual(sentKeys, [
      'address_line',
      'city',
      'locality',
      'name',
      'postal_code',
      'state',
    ]);
    assert.equal(store.recordedDetailUpdates[0].values.locality, null);
    assert.equal(
      store.recordedDetailUpdates[0].values.name,
      'BinRo Residency Prime'
    );

    const savedRow = store.properties.get('prop-1');
    assert.equal(savedRow?.owner_user_id, 'owner-1');
    assert.equal(savedRow?.currency_code, 'INR');
    assert.equal(savedRow?.timezone, 'Asia/Kolkata');
    assert.equal(savedRow?.status, 'active');

    assert.equal(accessRefreshes.length, 1);
    assert.deepEqual(accessRefreshes[0], {
      forceFresh: true,
      preferredPropertyId: 'prop-1',
    });

    assert.equal(events.length, 1);
    assert.equal(events[0].propertyId, 'prop-1');
    assert.equal(events[0].userId, 'owner-1');
    assert.equal(events[0].source, 'settings');
    assert.deepEqual(events[0].domains, ['property', 'home']);
    assert.equal(events[0].reason, 'confirmed');

    controller.dispose();
  });

  it('blocks warden or cross-property edits and blocks duplicate concurrent updates', async () => {
    const deferredUpdate = createDeferred<SettingsQueryResponse<PropertyRowRaw>>();
    const store = createInMemorySettingsAdapter({
      overrides: {
        updateOwnedPropertyDetails: async () => deferredUpdate.promise,
      },
    });

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });

    // Warden context: cannot manage active property.
    controller.setContext({
      userId: 'warden-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: false,
      canCreateProperty: false,
    });

    const wardenAttempt = await controller.updatePropertyDetails('prop-1', {
      propertyName: 'Hacked PG',
      addressLine: '',
      locality: '',
      city: '',
      state: '',
      postalCode: '',
    });
    assert.equal(wardenAttempt.ok, false);
    if (!wardenAttempt.ok) {
      assert.equal(wardenAttempt.category, 'permission');
    }

    // Owner context trying to edit a different property ID.
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });
    const wrongProp = await controller.updatePropertyDetails('prop-other', {
      propertyName: 'Other PG',
      addressLine: '',
      locality: '',
      city: '',
      state: '',
      postalCode: '',
    });
    assert.equal(wrongProp.ok, false);
    if (!wrongProp.ok) {
      assert.equal(wrongProp.category, 'permission');
    }

    // Single-flight duplicate prevention.
    const first = controller.updatePropertyDetails('prop-1', {
      propertyName: 'Updated PG',
      addressLine: '',
      locality: '',
      city: '',
      state: '',
      postalCode: '',
    });
    const second = await controller.updatePropertyDetails('prop-1', {
      propertyName: 'Updated PG 2',
      addressLine: '',
      locality: '',
      city: '',
      state: '',
      postalCode: '',
    });
    assert.equal(second.ok, false);

    deferredUpdate.resolve({
      data: [makePropertyRow({ name: 'Updated PG' })],
      error: null,
    });
    const firstRes = await first;
    assert.equal(firstRes.ok, true);

    // Repository enforces 42501 when RLS returns 0 rows.
    const otherOwnerAdapter = createInMemorySettingsAdapter().adapter;
    await assert.rejects(
      () =>
        updateOwnedPropertyDetails(otherOwnerAdapter, 'stranger-1', 'prop-1', {
          name: 'Unauthorized',
          addressLine: null,
          locality: null,
          city: null,
          state: null,
          postalCode: null,
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === '42501'
    );

    controller.dispose();
  });
});

describe('Stage 12 Phase 6 — Additional Property Creation', () => {
  it('creates an additional property with canonical owner_user_id, keeps current active property selected, and blocks wardens', async () => {
    const store = createInMemorySettingsAdapter();
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => events.push(event));

    const accessRefreshes: {
      forceFresh?: boolean;
      preferredPropertyId?: string | null;
    }[] = [];
    let onboardingRefreshed = 0;

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
      invalidationBus: bus,
      refreshAccess: async (opts) => {
        accessRefreshes.push(opts ?? {});
      },
      refreshOnboarding: async () => {
        onboardingRefreshed += 1;
      },
    });

    // Warden blocked from creating properties.
    controller.setContext({
      userId: 'warden-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: false,
      canCreateProperty: false,
    });
    const wardenRes = await controller.createAdditionalProperty({
      propertyName: 'Unauthorized PG',
      addressLine: '1 Road',
      locality: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    });
    assert.equal(wardenRes.ok, false);
    if (!wardenRes.ok) {
      assert.equal(wardenRes.category, 'permission');
    }
    assert.equal(store.recordedInserts.length, 0);

    // Owner creates second property.
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });
    const ownerRes = await controller.createAdditionalProperty({
      propertyName: 'BinRo HSR Layout',
      addressLine: '14th Main Sector 2',
      locality: 'HSR Layout',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560102',
    });
    assert.equal(ownerRes.ok, true);
    assert.equal(store.recordedInserts.length, 1);
    assert.equal(store.recordedInserts[0].owner_user_id, 'owner-1');
    assert.equal(store.recordedInserts[0].currency_code, 'INR');
    assert.equal(store.recordedInserts[0].timezone, 'Asia/Kolkata');
    assert.equal(store.recordedInserts[0].country_code, 'IN');
    assert.equal(store.recordedInserts[0].status, 'active');

    // Keeps existing property selected so user deliberately chooses to switch.
    assert.equal(accessRefreshes.length, 1);
    assert.equal(accessRefreshes[0].preferredPropertyId, 'prop-1');
    assert.equal(onboardingRefreshed, 1);
    assert.equal(controller.getSnapshot().createdProperty?.name, 'BinRo HSR Layout');
    assert.equal(events.length, 1);
    assert.equal(events[0].propertyId, 'prop-new-1');

    // Verify repository directly rejects missing owner mismatch.
    const badInsertAdapter = createInMemorySettingsAdapter({
      overrides: {
        insertOwnedProperty: async () => ({
          data: [makePropertyRow({ id: 'x', owner_user_id: 'someone-else' })],
          error: null,
        }),
      },
    }).adapter;
    await assert.rejects(() =>
      createAdditionalOwnedProperty(badInsertAdapter, 'owner-1', {
        name: 'Bad',
        addressLine: '1',
        locality: null,
        city: 'C',
        state: 'S',
        postalCode: '560001',
      })
    );

    controller.dispose();
  });

  it('prevents duplicate concurrent property creation requests', async () => {
    const deferredInsert = createDeferred<SettingsQueryResponse<PropertyRowRaw>>();
    let calls = 0;
    const store = createInMemorySettingsAdapter({
      overrides: {
        insertOwnedProperty: async () => {
          calls += 1;
          return deferredInsert.promise;
        },
      },
    });

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });

    const payload = {
      propertyName: 'BinRo Indiranagar',
      addressLine: '100 Feet Road',
      locality: '',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
    };
    const p1 = controller.createAdditionalProperty(payload);
    const p2 = await controller.createAdditionalProperty(payload);
    assert.equal(p2.ok, false);
    assert.equal(calls, 1);

    deferredInsert.resolve({
      data: [makePropertyRow({ id: 'prop-2', name: 'BinRo Indiranagar' })],
      error: null,
    });
    const r1 = await p1;
    assert.equal(r1.ok, true);

    controller.dispose();
  });
});

describe('Stage 12 Phase 6 — Archive Safety, Archival & Reactivation', () => {
  it('blocks archival when active stays, active agreements, or open deposits exist and never deletes data', async () => {
    const reasons = buildArchiveBlockingReasons({
      activeStayCount: 1,
      activeAgreementCount: 2,
      openDepositCount: 1,
    });
    assert.equal(reasons.length, 3);
    assert.ok(reasons[0].includes('1 active tenant stay'));
    assert.ok(reasons[1].includes('2 active rent agreements'));
    assert.ok(reasons[2].includes('1 open security deposit'));

    const store = createInMemorySettingsAdapter({
      activeStaysByProperty: { 'prop-1': ['stay-1'] },
      activeAgreementsByProperty: { 'prop-1': [] },
      openDepositsByProperty: { 'prop-1': ['dep-1', 'dep-2'] },
    });

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });

    const outcome = await controller.archiveProperty('prop-1');
    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.category, 'blocked_by_records');
      assert.equal(outcome.eligibility?.canArchive, false);
      assert.equal(outcome.eligibility?.activeStayCount, 1);
      assert.equal(outcome.eligibility?.openDepositCount, 2);
    }
    assert.equal(store.recordedStatusTransitions.length, 0);
    assert.equal(store.properties.get('prop-1')?.status, 'active');

    controller.dispose();
  });

  it('fails closed when pre-archive eligibility query fails', async () => {
    const store = createInMemorySettingsAdapter({
      overrides: {
        selectOpenDepositIds: async () => ({
          data: null,
          error: { message: 'Temporary database error', status: 503 },
        }),
      },
    });

    await assert.rejects(() =>
      checkPropertyArchiveEligibility(store.adapter, 'prop-1')
    );

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
    });
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });

    const res = await controller.archiveProperty('prop-1');
    assert.equal(res.ok, false);
    assert.equal(store.recordedStatusTransitions.length, 0);
    assert.equal(store.properties.get('prop-1')?.status, 'active');

    controller.dispose();
  });

  it('archives eligible property, isolates archived property from active access, allows owner discovery & reactivation, and handles idempotent duplicate calls', async () => {
    const store = createInMemorySettingsAdapter({
      properties: [
        makePropertyRow({ id: 'prop-1', name: 'Primary PG', status: 'active' }),
        makePropertyRow({
          id: 'prop-2',
          name: 'Secondary PG',
          status: 'active',
          created_at: '2026-02-01T00:00:00.000Z',
        }),
        makePropertyRow({
          id: 'prop-other',
          owner_user_id: 'owner-2',
          name: 'Other Owner Archived PG',
          status: 'archived',
        }),
      ],
    });

    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => events.push(event));

    const accessClient = createMockAccessClient({
      getProperties: () => Array.from(store.properties.values()),
    });

    const accessController = createAccessController({
      resolveClient: () => ({ ok: true, client: accessClient }),
    });
    accessController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await flushMicrotasks();
    assert.equal(accessController.getSnapshot().properties.length, 2);
    assert.equal(accessController.getSnapshot().activePropertyId, 'prop-1');

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter: store.adapter }),
      invalidationBus: bus,
      refreshAccess: (opts) => accessController.refreshAccess(opts),
    });

    // Warden blocked from archiving.
    controller.setContext({
      userId: 'warden-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: false,
      canCreateProperty: false,
    });
    const wardenArchive = await controller.archiveProperty('prop-1');
    assert.equal(wardenArchive.ok, false);
    if (!wardenArchive.ok) {
      assert.equal(wardenArchive.category, 'permission');
    }

    // Owner archives prop-1 (eligible: zero active stays/agreements/deposits).
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });
    const archived = await controller.archiveProperty('prop-1');
    assert.equal(archived.ok, true);
    if (archived.ok) {
      assert.equal(archived.changed, true);
      assert.equal(archived.property.status, 'archived');
    }
    assert.equal(events.length, 1);
    assert.equal(events[0].mutationKey, 'property_archive:prop-1');

    // AccessContext automatically removes archived prop-1 from ordinary active list
    // and falls back safely to remaining active prop-2!
    assert.equal(accessController.getSnapshot().properties.length, 1);
    assert.equal(accessController.getSnapshot().activePropertyId, 'prop-2');
    assert.equal(accessController.getSnapshot().archivedPropertyCount, 1);

    // Duplicate archive transition returns deterministic `changed: false` with zero extra invalidation.
    const dupArchive = await transitionOwnedPropertyStatus(
      store.adapter,
      'owner-1',
      'prop-1',
      'active',
      'archived'
    );
    assert.equal(dupArchive.changed, false);
    assert.equal(dupArchive.property.status, 'archived');

    // Owner discovers ONLY their own archived properties (never owner-2's archived property).
    const ownedArchived = await fetchOwnedArchivedProperties(
      store.adapter,
      'owner-1'
    );
    assert.deepEqual(
      ownedArchived.map((p) => p.id),
      ['prop-1']
    );

    // Warden discovers zero owned archived properties.
    const wardenArchived = await fetchOwnedArchivedProperties(
      store.adapter,
      'warden-1'
    );
    assert.equal(wardenArchived.length, 0);

    // Now archive the LAST active property (prop-2) -> drops cleanly to no_access with archivedPropertyCount = 2.
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-2',
      canManageActiveProperty: true,
      canCreateProperty: true,
    });
    const archivedLast = await controller.archiveProperty('prop-2');
    assert.equal(archivedLast.ok, true);
    assert.equal(accessController.getSnapshot().status, 'no_access');
    assert.equal(accessController.getSnapshot().activeProperty, null);
    assert.equal(accessController.getSnapshot().archivedPropertyCount, 2);

    // Reactivate prop-1 from /no-access context (activePropertyId = null).
    controller.setContext({
      userId: 'owner-1',
      activePropertyId: null,
      canManageActiveProperty: false,
      canCreateProperty: false,
      loadArchivedProperties: true,
    });
    await flushMicrotasks();
    assert.equal(controller.getSnapshot().archivedProperties.length, 2);

    const restored = await controller.reactivateProperty('prop-1');
    assert.equal(restored.ok, true);
    if (restored.ok) {
      assert.equal(restored.changed, true);
      assert.equal(restored.property.status, 'active');
    }
    // Restored owner access immediately selects prop-1 without duplicating rows.
    assert.equal(accessController.getSnapshot().status, 'owner');
    assert.equal(accessController.getSnapshot().activePropertyId, 'prop-1');
    assert.equal(accessController.getSnapshot().properties.length, 1);
    assert.equal(accessController.getSnapshot().archivedPropertyCount, 1);
    assert.equal(store.properties.size, 3); // zero rows deleted or duplicated!

    // Duplicate reactivate returns deterministic changed: false with zero extra invalidation.
    const eventsBeforeDup = events.length;
    const dupRestore = await controller.reactivateProperty('prop-1');
    assert.equal(dupRestore.ok, true);
    if (dupRestore.ok) {
      assert.equal(dupRestore.changed, false);
    }
    assert.equal(events.length, eventsBeforeDup);

    // Fetch details still works for owner's own row and returns null for another owner.
    assert.ok(await fetchOwnedPropertyDetails(store.adapter, 'owner-1', 'prop-1'));
    assert.equal(
      await fetchOwnedPropertyDetails(store.adapter, 'owner-1', 'prop-other'),
      null
    );

    // Double check fetchAuthorizedProperties directly excludes archived properties.
    const authFetch = await fetchAuthorizedProperties(accessClient, 'owner-1');
    assert.deepEqual(
      authFetch.properties.map((p) => p.id),
      ['prop-1']
    );
    assert.equal(authFetch.archivedPropertyCount, 1);

    controller.dispose();
    accessController.dispose();
  });
});

describe('Stage 12 Phase 6 — Multi-Property Switching, Invalidation & Route Security', () => {
  it('switches properties cleanly via AccessController and discards stale responses', async () => {
    const rows = [
      makePropertyRow({ id: 'prop-1', name: 'North PG' }),
      makePropertyRow({
        id: 'prop-2',
        name: 'South PG',
        created_at: '2026-03-01T00:00:00.000Z',
      }),
    ];

    let callIndex = 0;
    const slowRefresh = createDeferred<AccessQueryResponse<PropertyAccessRow>>();

    const accessClient = createMockAccessClient({
      getProperties: () => rows,
      delayPropertiesQuery: () => {
        callIndex += 1;
        if (callIndex === 2) {
          return slowRefresh.promise;
        }
        return null;
      },
    });

    const controller = createAccessController({
      resolveClient: () => ({ ok: true, client: accessClient }),
    });
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await flushMicrotasks();
    assert.equal(controller.getSnapshot().activePropertyId, 'prop-1');

    // Kick off a slow refresh (call #2) then immediately switch to prop-2 (call #3).
    const stalePromise = controller.refreshAccess({
      forceFresh: true,
      preferredPropertyId: 'prop-1',
    });
    const switchResult = await controller.switchActiveProperty('prop-2');
    assert.equal(switchResult.ok, true);
    assert.equal(controller.getSnapshot().activePropertyId, 'prop-2');

    // Resolve slow earlier refresh late — MUST NOT revert back to prop-1!
    slowRefresh.resolve({
      data: rows.map((r) => ({
        id: r.id,
        owner_user_id: r.owner_user_id,
        name: r.name,
        city: r.city,
        state: r.state,
        status: r.status,
        currency_code: r.currency_code,
        created_at: r.created_at,
      })),
      error: null,
    });
    await stalePromise;
    assert.equal(controller.getSnapshot().activePropertyId, 'prop-2');

    controller.dispose();
  });

  it('scopes PropertyInvalidationBus property/home domain versions strictly per property', () => {
    const bus = createPropertyInvalidationBus();
    bus.publish({
      propertyId: 'prop-1',
      userId: 'owner-1',
      source: 'settings',
      domains: ['property', 'home'],
      reason: 'confirmed',
    });

    assert.equal(bus.getVersion('prop-1', 'property'), 1);
    assert.equal(bus.getVersion('prop-1', 'home'), 1);
    assert.equal(bus.getVersion('prop-2', 'property'), 0);
    assert.equal(bus.getVersion('prop-2', 'home'), 0);
  });

  it('enforces owner-only route access across all four new /settings/* routes', () => {
    const ownerOnlySettingsRoutes: AppRouteIdentifier[] = [
      '/settings/profile',
      '/settings/edit-property',
      '/settings/add-property',
      '/settings/archived-properties',
    ];

    const base = {
      isAuthLoading: false,
      isAuthenticated: true,
      onboardingStatus: 'completed' as const,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };

    for (const route of ownerOnlySettingsRoutes) {
      const ownerEval = evaluateRouteNavigation(route, {
        ...base,
        accessStatus: 'owner',
        activeRole: 'owner',
      });
      assert.equal(ownerEval.allowed, true, `Owner should access ${route}`);
      assert.equal(ownerEval.redirectTo, null);

      const wardenEval = evaluateRouteNavigation(route, {
        ...base,
        accessStatus: 'warden',
        activeRole: 'warden',
      });
      assert.equal(wardenEval.allowed, false, `Warden must NOT access ${route}`);
      assert.equal(wardenEval.redirectTo, '/');

      const noAccessEval = evaluateRouteNavigation(route, {
        ...base,
        accessStatus: 'no_access',
        activeRole: null,
        archivedPropertyCount: 1,
      });
      assert.equal(noAccessEval.allowed, false, `No-access user blocked from ${route}`);
      assert.equal(noAccessEval.redirectTo, '/no-access');

      const unauthEval = evaluateRouteNavigation(route, {
        ...base,
        isAuthenticated: false,
        accessStatus: 'unauthenticated',
        activeRole: null,
      });
      assert.equal(unauthEval.allowed, false, `Unauth user blocked from ${route}`);
      assert.equal(unauthEval.redirectTo, '/sign-in');
    }

    // Main /settings screen remains accessible to both owners and wardens.
    const wardenSettings = evaluateRouteNavigation('/settings', {
      ...base,
      accessStatus: 'warden',
      activeRole: 'warden',
    });
    assert.equal(wardenSettings.allowed, true);
  });
});

describe('Stage 12 Phase 6 — Static Security & Boundary Audit', () => {
  const repoRoot = path.resolve(__dirname, '../../../..');

  const phase6Files = [
    'src/features/settings/types.ts',
    'src/features/settings/errors.ts',
    'src/features/settings/validation.ts',
    'src/features/settings/repository.ts',
    'src/features/settings/client.ts',
    'src/features/settings/profile-controller.ts',
    'src/features/settings/property-controller.ts',
    'src/features/settings/index.ts',
    'src/app/(app)/settings/index.tsx',
    'src/app/(app)/settings/profile.tsx',
    'src/app/(app)/settings/edit-property.tsx',
    'src/app/(app)/settings/add-property.tsx',
    'src/app/(app)/settings/archived-properties.tsx',
    'src/app/(auth)/no-access.tsx',
  ];

  it('contains zero unsafe casts, console statements, browser dialogs, private schema refs, deletes, or property_members writes', () => {
    const forbidden: { label: string; regex: RegExp }[] = [
      { label: 'as any', regex: /\bas\s+any\b/ },
      { label: 'as unknown', regex: /\bas\s+unknown\b/ },
      { label: '@ts-ignore', regex: /@ts-ignore/ },
      { label: '@ts-expect-error', regex: /@ts-expect-error/ },
      { label: 'console.*', regex: /\bconsole\.(log|warn|error|info|debug)\s*\(/ },
      { label: 'window.alert', regex: /\bwindow\.alert\b/ },
      { label: 'window.open', regex: /\bwindow\.open\b/ },
      { label: 'app_private', regex: /\bapp_private\b/ },
      { label: 'service_role', regex: /\bservice_role\b/ },
      { label: 'supabase .delete(', regex: /from\(\s*['"][^'"]+['"]\s*\)[\s\S]{0,120}\.delete\s*\(/ },
      { label: "from('property_members')", regex: /from\(\s*['"]property_members['"]\s*\)/ },
    ];

    for (const relPath of phase6Files) {
      const fullPath = path.join(repoRoot, relPath);
      const source = fs.readFileSync(fullPath, 'utf8');
      for (const rule of forbidden) {
        assert.equal(
          rule.regex.test(source),
          false,
          `Forbidden pattern "${rule.label}" found in ${relPath}`
        );
      }
    }
  });

  it('registers all four owner-only settings screens inside Stack.Protected guard={guards.canAccessOwnerRoutes}', () => {
    const layoutPath = path.join(repoRoot, 'src/app/(app)/_layout.tsx');
    const source = fs.readFileSync(layoutPath, 'utf8');
    const ownerBlockStart = source.indexOf('guard={guards.canAccessOwnerRoutes}');
    assert.ok(ownerBlockStart >= 0, 'Missing canAccessOwnerRoutes Stack.Protected');
    const ownerBlockEnd = source.indexOf('</Stack.Protected>', ownerBlockStart);
    assert.ok(ownerBlockEnd > ownerBlockStart);
    const ownerBlock = source.slice(ownerBlockStart, ownerBlockEnd);

    for (const screenName of [
      'settings/profile',
      'settings/edit-property',
      'settings/add-property',
      'settings/archived-properties',
    ]) {
      assert.ok(
        ownerBlock.includes(`name="${screenName}"`),
        `Expected ${screenName} inside owner-only Stack.Protected`
      );
    }
  });

  it('uses ConfirmDialog for property archival and reactivation across edit-property, archived-properties, and no-access', () => {
    for (const relPath of [
      'src/app/(app)/settings/edit-property.tsx',
      'src/app/(app)/settings/archived-properties.tsx',
      'src/app/(auth)/no-access.tsx',
    ]) {
      const source = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
      assert.ok(
        source.includes('<ConfirmDialog'),
        `Expected <ConfirmDialog in ${relPath}`
      );
    }
  });
});
