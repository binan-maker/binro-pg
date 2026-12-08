/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  createPropertyInvalidationBus,
  type PropertyInvalidationEvent,
} from '@/features/access/property-invalidation';

import { classifyAndMapSettingsError } from '../errors';
import { createPropertyManagementController } from '../property-controller';
import type { PropertyRowRaw, SettingsDataAdapter } from '../types';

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

describe('Stage 13 — Property Archival Guard Error Mapping', () => {
  it('maps database check_violation archival guard rejections to blocked_by_records', () => {
    const stayBlocked = classifyAndMapSettingsError(
      {
        code: '23514',
        message: 'Cannot archive property while active tenant stays exist',
      },
      { isMutation: true }
    );
    assert.equal(stayBlocked.category, 'blocked_by_records');
    assert.equal(stayBlocked.isAmbiguous, false);
    assert.ok(stayBlocked.message.includes('active tenant stays'));

    const agreementBlocked = classifyAndMapSettingsError(
      {
        code: '23514',
        message: 'Cannot archive property while active rent agreements exist',
      },
      { isMutation: true }
    );
    assert.equal(agreementBlocked.category, 'blocked_by_records');
    assert.equal(agreementBlocked.isAmbiguous, false);
    assert.ok(agreementBlocked.message.includes('active rent agreements'));

    const depositBlocked = classifyAndMapSettingsError(
      {
        code: '23514',
        message: 'Cannot archive property while open security deposits exist',
      },
      { isMutation: true }
    );
    assert.equal(depositBlocked.category, 'blocked_by_records');
    assert.equal(depositBlocked.isAmbiguous, false);
    assert.ok(depositBlocked.message.includes('open security deposits'));

    const combinedBlocked = classifyAndMapSettingsError(
      {
        code: '23514',
        message:
          'Cannot archive property while active tenant stays, active rent agreements, open security deposits exist',
      },
      { isMutation: true }
    );
    assert.equal(combinedBlocked.category, 'blocked_by_records');
    assert.equal(combinedBlocked.isAmbiguous, false);
    assert.ok(combinedBlocked.message.includes('active tenant stays'));
    assert.ok(combinedBlocked.message.includes('active rent agreements'));
    assert.ok(combinedBlocked.message.includes('open security deposits'));

    const messageOnlyBlocked = classifyAndMapSettingsError(
      new Error('Cannot archive property while active records remain'),
      { isMutation: true }
    );
    assert.equal(messageOnlyBlocked.category, 'blocked_by_records');
    assert.equal(messageOnlyBlocked.isAmbiguous, false);
  });

  it('keeps non-archival 23514 check constraint errors mapped to validation', () => {
    const validationErr = classifyAndMapSettingsError(
      {
        code: '23514',
        message:
          'new row for relation "properties" violates check constraint "properties_name_check"',
      },
      { isMutation: true }
    );
    assert.equal(validationErr.category, 'validation');
    assert.equal(validationErr.isAmbiguous, false);

    const permissionErr = classifyAndMapSettingsError(
      {
        code: '42501',
        message: 'new row violates row-level security policy for table "properties"',
      },
      { isMutation: true }
    );
    assert.equal(permissionErr.category, 'permission');
    assert.equal(permissionErr.isAmbiguous, false);
  });

  it('surfaces blocked_by_records from controller.archiveProperty when DB guard blocks a concurrent race', async () => {
    const property = makePropertyRow({ id: 'prop-1', status: 'active' });
    let updateCalls = 0;

    const adapter: SettingsDataAdapter = {
      selectOwnProfile: async () => ({ data: [], error: null }),
      updateOwnProfileFullName: async () => ({ data: [], error: null }),
      selectOwnedPropertyById: async (_ownerId, propId) => ({
        data: propId === property.id ? [property] : [],
        error: null,
      }),
      selectOwnedArchivedProperties: async () => ({ data: [], error: null }),
      updateOwnedPropertyDetails: async () => ({ data: [], error: null }),
      insertOwnedProperty: async () => ({ data: [], error: null }),
      updateOwnedPropertyStatus: async () => {
        updateCalls += 1;
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Cannot archive property while active tenant stays, active rent agreements exist',
          },
        };
      },
      // Simulate clean pre-archive check immediately before concurrent insert commits.
      selectActiveStayIds: async () => ({ data: [], error: null }),
      selectActiveAgreementIds: async () => ({ data: [], error: null }),
      selectOpenDepositIds: async () => ({ data: [], error: null }),
    };

    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => events.push(event));

    const controller = createPropertyManagementController({
      resolveAdapter: () => ({ ok: true, adapter }),
      invalidationBus: bus,
    });

    controller.setContext({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      canManageActiveProperty: true,
      canCreateProperty: true,
      loadCurrentProperty: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(controller.getSnapshot().currentProperty?.status, 'active');

    const outcome = await controller.archiveProperty('prop-1');
    assert.equal(updateCalls, 1);
    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.category, 'blocked_by_records');
      assert.equal(outcome.isAmbiguous, false);
      assert.ok(outcome.error.includes('active tenant stays'));
      assert.ok(outcome.error.includes('active rent agreements'));
    }

    const snapshot = controller.getSnapshot();
    assert.equal(snapshot.currentProperty?.status, 'active');
    assert.equal(snapshot.mutatingStatusPropertyId, null);
    assert.equal(snapshot.mutatingStatusAction, null);
    assert.equal(snapshot.feedback?.tone, 'error');
    assert.equal(snapshot.feedback?.isAmbiguous, false);
    assert.equal(events.length, 0);

    controller.dispose();
  });
});
