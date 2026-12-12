/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Session, User } from '@supabase/supabase-js';

import {
  describeSupabaseConfigForDiagnostics,
  validateSupabaseEnv,
} from '@/lib/supabase/env';

import { createAuthController } from '../../auth/auth-controller';
import type { SupabaseAuthClientLike } from '../../auth/types';
import { createAccessController } from '../access-controller';
import {
  AccessQueryError,
  AccessResolutionError,
  classifyAndMapAccessError,
  isRetryableAccessError,
} from '../errors';
import { fetchAuthorizedProperties } from '../repository';
import {
  ensureAuthenticatedAccessSession,
  finalizePostgrestResponse,
} from '../supabase-access-adapter';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertyAccessRow,
  PropertyMemberAccessRow,
} from '../types';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' })
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.fakesignature`;
}

function makePropertyRow(overrides: Partial<PropertyAccessRow> = {}): PropertyAccessRow {
  return {
    id: overrides.id ?? 'prop-1',
    owner_user_id:
      overrides.owner_user_id === undefined ? 'owner-1' : overrides.owner_user_id,
    name: overrides.name ?? 'Green Valley PG',
    city: overrides.city ?? 'Bengaluru',
    state: overrides.state ?? 'Karnataka',
    status: overrides.status ?? 'active',
    currency_code: overrides.currency_code ?? 'INR',
    created_at: overrides.created_at ?? '2026-12-01T00:00:00.000Z',
  };
}

function makeScriptedAccessClient(script: {
  ownedResponses?: AccessQueryResponse<PropertyAccessRow>[];
  memberResponses?: AccessQueryResponse<PropertyMemberAccessRow>[];
}) {
  let ownedCalls = 0;
  let memberCalls = 0;

  const client: AccessQueryClientLike = {
    from(table: 'properties' | 'property_members') {
      if (table === 'properties') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          then: <TResult1, TResult2>(
            onfulfilled?:
              | ((value: AccessQueryResponse<PropertyAccessRow>) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null
          ) => {
            const idx = Math.min(
              ownedCalls,
              Math.max(0, (script.ownedResponses?.length ?? 1) - 1)
            );
            ownedCalls += 1;
            const res = script.ownedResponses?.[idx] ?? {
              data: [],
              error: null,
              status: 200,
              statusText: 'OK',
            };
            return Promise.resolve(res).then(onfulfilled, onrejected);
          },
        } as unknown as ReturnType<AccessQueryClientLike['from']>;
        return chain;
      }

      const memberChain = {
        select: () => memberChain,
        eq: () => memberChain,
        order: () => memberChain,
        then: <TResult1, TResult2>(
          onfulfilled?:
            | ((
                value: AccessQueryResponse<PropertyMemberAccessRow>
              ) => TResult1 | PromiseLike<TResult1>)
            | null,
          onrejected?:
            | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
            | null
        ) => {
          const idx = Math.min(
            memberCalls,
            Math.max(0, (script.memberResponses?.length ?? 1) - 1)
          );
          memberCalls += 1;
          const res = script.memberResponses?.[idx] ?? {
            data: [],
            error: null,
            status: 200,
            statusText: 'OK',
          };
          return Promise.resolve(res).then(onfulfilled, onrejected);
        },
      } as unknown as ReturnType<AccessQueryClientLike['from']>;
      return memberChain;
    },
  } as AccessQueryClientLike;

  return {
    client,
    getStats: () => ({ ownedCalls, memberCalls }),
  };
}

describe('Access Verification Root-Cause Fixes', () => {
  it('validates extra URL paths and Supabase project ref mismatches without leaking secrets', () => {
    const validJwt = makeFakeJwt({ role: 'anon', ref: 'testprojref' });
    const withPath = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://testprojref.supabase.co/rest/v1',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: validJwt,
    });
    assert.equal(withPath.isValid, false);

    const mismatchedRef = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://otherprojref.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: validJwt,
    });
    assert.equal(mismatchedRef.isValid, false);
    if (!mismatchedRef.isValid) {
      assert.equal(mismatchedRef.message.includes(validJwt), false);
    }

    const matching = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://testprojref.supabase.co/',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: validJwt,
    });
    assert.equal(matching.isValid, true);
    if (matching.isValid) {
      const diag = describeSupabaseConfigForDiagnostics(matching.config);
      assert.equal(diag.host, 'testprojref.supabase.co');
      assert.equal(diag.keyFormat, 'jwt-anon');
      assert.equal(diag.jwtProjectRefMismatch, false);
    }
  });

  it('preserves PostgREST HTTP status/statusText when fetchAuthorizedProperties throws', async () => {
    const mocked = makeScriptedAccessClient({
      ownedResponses: [
        {
          data: null,
          error: {
            message: 'No suitable key or wrong key type',
            code: 'PGRST301',
            details: '',
            hint: '',
          },
          status: 401,
          statusText: 'Unauthorized',
        },
      ],
    });

    await assert.rejects(
      () => fetchAuthorizedProperties(mocked.client, 'owner-1'),
      (err: unknown) =>
        err instanceof AccessQueryError &&
        err.status === 401 &&
        err.statusText === 'Unauthorized' &&
        err.code === 'PGRST301'
    );
  });

  it('classifies PostgREST, API key, schema cache, Cloudflare 502, and AbortError responses accurately', () => {
    // 401 Invalid API key -> config (never unknown)
    const invalidApiKey = classifyAndMapAccessError(
      new AccessQueryError({
        message: 'Invalid API key',
        status: 401,
        hint: 'Double check your Supabase `anon` or `service_role` API key.',
      })
    );
    assert.equal(invalidApiKey.category, 'config');
    assert.equal(isRetryableAccessError(null, invalidApiKey.category), false);

    // 401 PGRST301 -> auth (never unknown)
    const pgrstAuth = classifyAndMapAccessError(
      new AccessQueryError({
        message: 'JWSError (CompactDecodeError)',
        code: 'PGRST301',
        status: 401,
      })
    );
    assert.equal(pgrstAuth.category, 'auth');
    assert.equal(isRetryableAccessError(null, pgrstAuth.category), false);

    // PGRST205 / 42P01 / 404 -> config
    const missingSchema = classifyAndMapAccessError(
      new AccessQueryError({
        message: "Could not find the table 'public.properties' in the schema cache",
        code: 'PGRST205',
        status: 404,
      })
    );
    assert.equal(missingSchema.category, 'config');

    // 502 Bad Gateway -> network & retryable
    const badGateway = classifyAndMapAccessError(
      new AccessQueryError({
        message: '<html><title>502 Bad Gateway</title></html>',
        status: 502,
        statusText: 'Bad Gateway',
      })
    );
    assert.equal(badGateway.category, 'network');
    assert.equal(isRetryableAccessError(null, badGateway.category), true);

    // PostgREST wrapped AbortError with status 0 -> network & retryable
    const wrappedAbort = classifyAndMapAccessError(
      new AccessQueryError({
        message: 'AbortError: Aborted',
        status: 0,
      })
    );
    assert.equal(wrappedAbort.category, 'network');
    assert.equal(isRetryableAccessError(null, wrappedAbort.category), true);

    // Genuine unexpected errors still fall back safely to unknown
    const unknown = classifyAndMapAccessError(new Error('unexpected sql error'));
    assert.equal(unknown.category, 'unknown');
    assert.equal(isRetryableAccessError(unknown, unknown.category), false);
  });

  it('prevents unauthenticated Supabase REST fallback when session is missing or refresh fails', async () => {
    const fetchErr = Object.assign(new Error('Network request failed'), {
      name: 'AuthRetryableFetchError',
    });

    await assert.rejects(
      () =>
        ensureAuthenticatedAccessSession({
          auth: {
            getSession: async () => ({ data: { session: null }, error: fetchErr }),
          },
        }),
      (err: unknown) => err === fetchErr
    );

    await assert.rejects(
      () =>
        ensureAuthenticatedAccessSession({
          auth: {
            getSession: async () => ({ data: { session: null }, error: null }),
          },
        }),
      (err: unknown) =>
        err instanceof AccessResolutionError && err.category === 'auth'
    );

    await ensureAuthenticatedAccessSession({
      auth: {
        getSession: async () => ({
          data: { session: { access_token: 'valid-jwt' } },
          error: null,
        }),
      },
    });

    // Empty 404 converted to 204 by postgrest-js is surfaced as 404 error
    const normalized404 = finalizePostgrestResponse('properties', {
      data: null,
      error: null,
      status: 204,
      statusText: 'No Content',
    });
    assert.equal(normalized404.status, 404);
    assert.ok(normalized404.error);
    assert.equal(classifyAndMapAccessError(normalized404.error).category, 'config');
  });

  it('retries bounded transient network errors and does not retry auth/config errors', async () => {
    const transientMock = makeScriptedAccessClient({
      ownedResponses: [
        {
          data: null,
          error: { message: 'AbortError: Aborted' },
          status: 0,
        },
        {
          data: [makePropertyRow({ id: 'prop-ok', owner_user_id: 'owner-1' })],
          error: null,
          status: 200,
        },
      ],
      memberResponses: [
        { data: [], error: null, status: 200 },
        { data: [], error: null, status: 200 },
      ],
    });

    const controller = createAccessController({
      resolveClient: () => ({ ok: true, client: transientMock.client }),
      retryDelaysMs: [5, 10],
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
      accessToken: 'tok-1',
    });

    await new Promise((r) => setTimeout(r, 35));
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-ok');
    assert.equal(transientMock.getStats().ownedCalls, 2);
    controller.dispose();

    // Non-retryable 401 PGRST301 fails immediately without retrying
    const authErrMock = makeScriptedAccessClient({
      ownedResponses: [
        {
          data: null,
          error: { message: 'JWSError', code: 'PGRST301' },
          status: 401,
        },
      ],
    });

    const authErrController = createAccessController({
      resolveClient: () => ({ ok: true, client: authErrMock.client }),
      retryDelaysMs: [5, 10],
    });

    authErrController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
      accessToken: 'tok-bad',
    });

    await new Promise((r) => setTimeout(r, 25));
    assert.equal(authErrController.getSnapshot().status, 'error');
    assert.equal(authErrController.getSnapshot().errorCategory, 'auth');
    assert.equal(authErrMock.getStats().ownedCalls, 1);
    authErrController.dispose();
  });

  it('re-verifies access when TOKEN_REFRESHED arrives in no_access state', async () => {
    const mock = makeScriptedAccessClient({
      ownedResponses: [
        { data: [], error: null, status: 200 },
        {
          data: [makePropertyRow({ id: 'prop-recovered', owner_user_id: 'owner-1' })],
          error: null,
          status: 200,
        },
      ],
      memberResponses: [
        { data: [], error: null, status: 200 },
        { data: [], error: null, status: 200 },
      ],
    });

    const controller = createAccessController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
      accessToken: 'stale-tok',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(controller.getSnapshot().status, 'no_access');

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
      accessToken: 'fresh-tok',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-recovered');
    controller.dispose();
  });

  it('surfaces AuthController initial hydration errors even if INITIAL_SESSION fired null first', async () => {
    let authListener:
      | ((event: 'INITIAL_SESSION' | 'SIGNED_IN', session: Session | null) => void)
      | null = null;

    const fakeAuth: SupabaseAuthClientLike = {
      getSession: async () => {
        authListener?.('INITIAL_SESSION', null);
        return {
          data: { session: null },
          error: { message: 'Network request failed', name: 'AuthRetryableFetchError' },
        };
      },
      onAuthStateChange: (cb) => {
        authListener = cb as typeof authListener;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signInWithOtp: async () => ({
        data: { user: null, session: null },
        error: null,
      }),
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: null,
      }),
      signOut: async () => ({ error: null }),
    };

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: fakeAuth }),
    });
    controller.start();
    await new Promise((r) => setTimeout(r, 15));

    const snap = controller.getSnapshot();
    assert.equal(snap.isLoading, false);
    assert.equal(snap.isAuthenticated, false);
    assert.match(snap.authError ?? '', /internet connection/i);

    // Suppress unused User type warning
    const unusedCheck: User | null = snap.user;
    assert.equal(unusedCheck, null);

    controller.dispose();
  });
});
