import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  executeAddPropertyToBusiness,
  executeCancelPendingOwner,
  executeCreateBusinessWithOwner,
  executeMarkOwnerOnboardingSent,
  executeUpdateBusinessStatus,
  type AdminApiAuthorizer,
} from '@/lib/admin/business-mutations';
import {
  addPropertyToBusiness,
  cancelPendingOwnerRegistration,
  createBusinessWithOwner,
  getBusinessDetail,
  markOwnerOnboardingSent,
  updateBusinessStatus,
} from '@/lib/admin/rpc';
import type { VerifiedPlatformAdmin } from '@/types/admin';

const VALID_BUSINESS_ID = '11111111-1111-4111-8111-111111111111';
const VALID_REG_ID = '22222222-2222-4222-8222-222222222222';
const SERVER_ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SPOOFED_ADMIN_ID = '99999999-9999-4999-8999-999999999999';

const VERIFIED_ADMIN: VerifiedPlatformAdmin = {
  id: SERVER_ADMIN_ID,
  authUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  displayName: 'Priya Sharma',
  role: 'platform_admin',
  status: 'active',
};

const unauthenticatedAuthorizer: AdminApiAuthorizer = async () => ({
  ok: false,
  status: 401,
  error: 'Authentication required.',
});

const forbiddenAuthorizer: AdminApiAuthorizer = async () => ({
  ok: false,
  status: 403,
  error: 'Active platform administrator authorization is required.',
});

const authorizedAuthorizer: AdminApiAuthorizer = async () => ({
  ok: true,
  admin: VERIFIED_ADMIN,
});

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (fullPath.endsWith('.ts') || fullPath.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }
  return results;
}

test('unauthorized or unauthenticated callers are rejected before any mutation RPC runs', async () => {
  let rpcCalled = false;
  const failIfCalled = async () => {
    rpcCalled = true;
    throw new Error('RPC must never execute when unauthorized');
  };

  for (const authorizer of [unauthenticatedAuthorizer, forbiddenAuthorizer]) {
    const createRes = await executeCreateBusinessWithOwner(
      {
        businessName: 'Alpha PG',
        propertyName: 'Alpha Stay',
        addressLine: '1 Main Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        pendingOwnerPhone: '9876543210',
        authorizedContactEntry: true,
      },
      { authorize: authorizer, createBusiness: failIfCalled },
    );
    assert.equal(createRes.ok, false);

    const sentRes = await executeMarkOwnerOnboardingSent(
      { registrationId: VALID_REG_ID, channel: 'manual' },
      { authorize: authorizer, markOnboardingSent: failIfCalled },
    );
    assert.equal(sentRes.ok, false);

    const cancelRes = await executeCancelPendingOwner(
      { registrationId: VALID_REG_ID, reason: 'Duplicate', confirmed: true },
      { authorize: authorizer, cancelPendingOwner: failIfCalled },
    );
    assert.equal(cancelRes.ok, false);

    const propRes = await executeAddPropertyToBusiness(
      {
        businessId: VALID_BUSINESS_ID,
        propertyName: 'Wing B',
        addressLine: '10 Cross',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
      },
      { authorize: authorizer, addProperty: failIfCalled },
    );
    assert.equal(propRes.ok, false);

    const statusRes = await executeUpdateBusinessStatus(
      {
        businessId: VALID_BUSINESS_ID,
        newStatus: 'suspended',
        reason: 'Policy review',
        confirmed: true,
      },
      { authorize: authorizer, updateStatus: failIfCalled },
    );
    assert.equal(statusRes.ok, false);
  }

  assert.equal(rpcCalled, false);
});

test('mutation executors derive admin identity exclusively from server authorization and strip spoofed admin IDs', async () => {
  const observedAdminIds: string[] = [];
  const observedInputs: Record<string, unknown>[] = [];

  const resCreate = await executeCreateBusinessWithOwner(
    {
      p_admin_id: SPOOFED_ADMIN_ID,
      adminId: SPOOFED_ADMIN_ID,
      businessName: 'Sunrise Living',
      legalName: null,
      propertyName: 'Sunrise 1',
      addressLine: '22 Residency Rd',
      locality: 'Ashok Nagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560025',
      pendingOwnerPhone: '9876543210',
      pendingOwnerName: 'Kiran Patel',
      notes: 'Verified call',
      authorizedContactEntry: true,
    },
    {
      authorize: authorizedAuthorizer,
      createBusiness: async (admin, input) => {
        observedAdminIds.push(admin.id);
        observedInputs.push(input as unknown as Record<string, unknown>);
        return {
          business_id: VALID_BUSINESS_ID,
          property_id: '33333333-3333-4333-8333-333333333333',
          registration_id: VALID_REG_ID,
          pending_phone_e164: '+919876543210',
          business_status: 'pending_owner',
          onboarding_status: 'pending_verification',
          initial_warden_membership_id: null,
        };
      },
    },
  );

  assert.equal(resCreate.ok, true);
  assert.deepEqual(observedAdminIds, [SERVER_ADMIN_ID]);
  assert.equal('p_admin_id' in observedInputs[0]!, false);
  assert.equal('adminId' in observedInputs[0]!, false);

  const resStatus = await executeUpdateBusinessStatus(
    {
      p_admin_id: SPOOFED_ADMIN_ID,
      businessId: VALID_BUSINESS_ID,
      newStatus: 'suspended',
      reason: 'Compliance verification pending',
      confirmed: true,
    },
    {
      authorize: authorizedAuthorizer,
      updateStatus: async (admin, input) => {
        observedAdminIds.push(admin.id);
        observedInputs.push(input as unknown as Record<string, unknown>);
        return {
          business_id: VALID_BUSINESS_ID,
          previous_status: 'active',
          new_status: 'suspended',
        };
      },
    },
  );

  assert.equal(resStatus.ok, true);
  assert.deepEqual(observedAdminIds, [SERVER_ADMIN_ID, SERVER_ADMIN_ID]);
  assert.equal('p_admin_id' in observedInputs[1]!, false);
});

test('RPC write wrappers reject inactive/non-platform admins and send server-derived p_admin_id to Supabase', async () => {
  const inactiveAdmin = {
    ...VERIFIED_ADMIN,
    status: 'suspended',
  } as unknown as VerifiedPlatformAdmin;

  await assert.rejects(
    () =>
      markOwnerOnboardingSent(inactiveAdmin, {
        registrationId: VALID_REG_ID,
        channel: 'manual',
      }),
    /Unauthorized internal administrator context/,
  );

  const prevEnv = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const prevFetch = globalThis.fetch;

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:59999';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';

  const recordedCalls: Array<{ url: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rawBody = typeof init?.body === 'string' ? init.body : '{}';
    const body = JSON.parse(rawBody) as Record<string, unknown>;
    recordedCalls.push({ url, body });

    if (url.endsWith('/admin_get_business_detail')) {
      return new Response(
        JSON.stringify({
          code: '23503',
          message: 'Business not found',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        business_id: VALID_BUSINESS_ID,
        property_id: '33333333-3333-4333-8333-333333333333',
        registration_id: VALID_REG_ID,
        business_status: 'pending_owner',
        pending_phone_e164: '+919876543210',
        onboarding_status: 'pending_verification',
        initial_warden_membership_id: null,
        onboarding_channel: 'sms_link',
        onboarding_sent_at: '2026-12-10T10:00:00Z',
        previous_status: 'active',
        new_status: 'suspended',
        status: 'cancelled',
        cancelled_at: '2026-12-10T10:00:00Z',
        owner_user_id: null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    await createBusinessWithOwner(VERIFIED_ADMIN, {
      businessName: 'Lotus PG',
      legalName: null,
      propertyName: 'Lotus Home',
      addressLine: '8 Church St',
      locality: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      pendingOwnerPhone: '+919876543210',
      pendingOwnerName: 'Ananya',
      notes: null,
      authorizedContactEntry: true,
    });

    await markOwnerOnboardingSent(VERIFIED_ADMIN, {
      registrationId: VALID_REG_ID,
      channel: 'sms_link',
    });

    await cancelPendingOwnerRegistration(VERIFIED_ADMIN, {
      registrationId: VALID_REG_ID,
      reason: 'Wrong contact',
      confirmed: true,
    });

    await addPropertyToBusiness(VERIFIED_ADMIN, {
      businessId: VALID_BUSINESS_ID,
      propertyName: 'Lotus Annex',
      addressLine: '9 Church St',
      locality: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    });

    await updateBusinessStatus(VERIFIED_ADMIN, {
      businessId: VALID_BUSINESS_ID,
      newStatus: 'suspended',
      reason: 'Audit hold',
      confirmed: true,
    });

    const missingDetail = await getBusinessDetail(VERIFIED_ADMIN, VALID_BUSINESS_ID);
    assert.equal(missingDetail, null);

    assert.equal(recordedCalls.length, 6);
    for (const call of recordedCalls) {
      assert.equal(call.body.p_admin_id, SERVER_ADMIN_ID);
    }
    assert.ok(recordedCalls[0]!.url.endsWith('/admin_create_business_with_owner'));
    assert.ok(recordedCalls[1]!.url.endsWith('/admin_mark_owner_onboarding_sent'));
    assert.ok(recordedCalls[2]!.url.endsWith('/admin_cancel_pending_owner_registration'));
    assert.ok(recordedCalls[3]!.url.endsWith('/admin_add_property_to_business'));
    assert.ok(recordedCalls[4]!.url.endsWith('/admin_update_business_status'));
    assert.ok(recordedCalls[5]!.url.endsWith('/admin_get_business_detail'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv.url;
    if (prevEnv.anon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevEnv.anon;
    if (prevEnv.service === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevEnv.service;
  }
});

test('client components never import service-role client, server-only admin modules, or SUPABASE_SERVICE_ROLE_KEY', () => {
  const srcDir = path.resolve(
    fileURLToPath(new URL('../src', import.meta.url)),
  );
  const files = collectFiles(srcDir);

  for (const filePath of files) {
    const content = readFileSync(filePath, 'utf8');
    const trimmed = content.trimStart();
    const isClientComponent =
      trimmed.startsWith("'use client'") || trimmed.startsWith('"use client"');

    if (isClientComponent) {
      assert.equal(
        content.includes('SUPABASE_SERVICE_ROLE_KEY'),
        false,
        `Client component ${filePath} must not reference SUPABASE_SERVICE_ROLE_KEY`,
      );
      assert.equal(
        content.includes('admin-client'),
        false,
        `Client component ${filePath} must not import admin-client`,
      );
      assert.equal(
        content.includes('@/lib/admin/'),
        false,
        `Client component ${filePath} must not import server-only @/lib/admin modules`,
      );
      assert.equal(
        content.includes("import 'server-only'"),
        false,
        `Client component ${filePath} must not import server-only`,
      );
    }
  }
});
