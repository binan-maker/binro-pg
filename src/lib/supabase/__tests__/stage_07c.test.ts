/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_MAX_SECURE_STORE_CHUNKS,
  DEFAULT_SECURE_STORE_CHUNK_BYTES,
  createChunkedSecureStorage,
  splitUtf8Chunks,
} from '../chunked-storage';
import {
  createConfiguredSupabaseClient,
  createSupabaseClientRegistry,
} from '../client-core';
import { validateSupabaseEnv } from '../env';
import {
  createSupabaseAppStateLifecycleController,
  type AutoRefreshClient,
} from '../lifecycle-core';
import {
  AppStateAdapter,
  AppStateSubscriptionLike,
  NativeAppStateStatus,
  SecureSessionStorageError,
  SecureStoreDriver,
  SupabaseConfigurationError,
} from '../types';
import { createWebSessionStorage } from '../web-storage';

interface MockDriverOptions {
  available?: boolean;
  maxValueBytes?: number;
  failOnSetCall?: number;
  failOnDeleteCall?: number;
  delayMs?: number;
  onSet?: (ctx: {
    key: string;
    value: string;
    call: number;
    store: Map<string, string>;
  }) => Promise<void> | void;
  onGet?: (ctx: {
    key: string;
    call: number;
    store: Map<string, string>;
  }) => Promise<void> | void;
  onDelete?: (ctx: {
    key: string;
    call: number;
    store: Map<string, string>;
  }) => Promise<void> | void;
}

function waitTick(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createMockSecureStoreDriver(options: MockDriverOptions = {}) {
  const store = new Map<string, string>();
  let available = options.available ?? true;
  let getCalls = 0;
  let setCalls = 0;
  let deleteCalls = 0;

  const driver: SecureStoreDriver = {
    async isAvailableAsync(): Promise<boolean> {
      return available;
    },
    async getItemAsync(key: string): Promise<string | null> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      getCalls += 1;
      if (options.delayMs) {
        await waitTick(options.delayMs);
      }
      if (options.onGet) {
        await options.onGet({ key, call: getCalls, store });
      }
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      setCalls += 1;
      if (options.delayMs) {
        await waitTick(options.delayMs);
      }
      if (options.onSet) {
        await options.onSet({ key, value, call: setCalls, store });
      }
      if (options.failOnSetCall !== undefined && setCalls === options.failOnSetCall) {
        throw new Error('Simulated native SecureStore write failure');
      }
      if (
        options.maxValueBytes !== undefined &&
        Buffer.byteLength(value, 'utf8') > options.maxValueBytes
      ) {
        throw new Error('Simulated native SecureStore size limit exceeded');
      }
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      deleteCalls += 1;
      if (options.delayMs) {
        await waitTick(options.delayMs);
      }
      if (options.onDelete) {
        await options.onDelete({ key, call: deleteCalls, store });
      }
      if (
        options.failOnDeleteCall !== undefined &&
        deleteCalls === options.failOnDeleteCall
      ) {
        throw new Error('Simulated native SecureStore delete failure');
      }
      store.delete(key);
    },
  };

  return {
    driver,
    store,
    getStats() {
      return { getCalls, setCalls, deleteCalls };
    },
    setAvailable(next: boolean) {
      available = next;
    },
    resetCounters() {
      getCalls = 0;
      setCalls = 0;
      deleteCalls = 0;
    },
  };
}

function makeFakeJwtWithRole(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${header}.${payload}.fakesignature`;
}

function createDeferred() {
  let resolve!: () => void;
  let reject!: (err?: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Stage 07C Environment Validation', () => {
  it('returns controlled validation errors when variables are missing without leaking values', () => {
    const result = validateSupabaseEnv({});
    assert.equal(result.isValid, false);
    if (!result.isValid) {
      assert.equal(result.issues.length, 2);
      assert.equal(result.issues[0].code, 'MISSING_SUPABASE_URL');
      assert.equal(result.issues[1].code, 'MISSING_SUPABASE_ANON_KEY');
    }
  });

  it('rejects placeholder values, invalid URLs, remote http://, service_role JWTs, and sb_secret_ keys without leaking keys', () => {
    const placeholder = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://your-project-ref.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'your-supabase-anon-or-publishable-key',
    });
    assert.equal(placeholder.isValid, false);

    const remoteHttp = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'http://example.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_example_key',
    });
    assert.equal(remoteHttp.isValid, false);

    const serviceRoleJwt = makeFakeJwtWithRole('service_role');
    const serviceRoleResult = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: serviceRoleJwt,
    });
    assert.equal(serviceRoleResult.isValid, false);
    if (!serviceRoleResult.isValid) {
      assert.equal(serviceRoleResult.issues[0].code, 'DISALLOWED_SERVICE_ROLE_KEY');
      assert.equal(serviceRoleResult.message.includes(serviceRoleJwt), false);
    }

    for (const secretKey of [
      'sb_secret_fake_test_token_12345',
      'SB_SECRET_UPPERCASE_TOKEN_999',
    ]) {
      const secretKeyResult = validateSupabaseEnv({
        EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: secretKey,
      });
      assert.equal(secretKeyResult.isValid, false);
      if (!secretKeyResult.isValid) {
        assert.equal(secretKeyResult.issues[0].code, 'DISALLOWED_SECRET_KEY');
        assert.equal(secretKeyResult.issues[0].variable, 'EXPO_PUBLIC_SUPABASE_ANON_KEY');
        assert.equal(secretKeyResult.message.includes(secretKey), false);
      }
    }
  });

  it('accepts valid publishable keys and anon JWTs for https and local emulator URLs', () => {
    const anonJwt = makeFakeJwtWithRole('anon');
    const prodAnonResult = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co/',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: anonJwt,
    });
    assert.equal(prodAnonResult.isValid, true);
    if (prodAnonResult.isValid) {
      assert.equal(prodAnonResult.config.url, 'https://example.supabase.co');
      assert.equal(prodAnonResult.config.anonKey, anonJwt);
    }

    const publishableKey = 'sb_publishable_prod_public_key_abc';
    const prodPublishableResult = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: publishableKey,
    });
    assert.equal(prodPublishableResult.isValid, true);
    if (prodPublishableResult.isValid) {
      assert.equal(prodPublishableResult.config.anonKey, publishableKey);
    }

    const emulatorResult = validateSupabaseEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'http://10.0.2.2:54321',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_local_dev_key',
    });
    assert.equal(emulatorResult.isValid, true);
  });
});

describe('Stage 07C Chunked Secure Session Storage', () => {
  it('supports basic setItem, getItem, removeItem, empty strings, and special key characters', async () => {
    const { driver, store } = createMockSecureStoreDriver({ maxValueBytes: 2048 });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(driver, {
      generateId: () => `g${++genCounter}`,
    });
    assert.equal(storage.isServer, false);

    assert.equal(await storage.getItem('sb-missing-key'), null);

    await storage.setItem('sb:auth/token@1', '{"access_token":"abc"}');
    assert.equal(await storage.getItem('sb:auth/token@1'), '{"access_token":"abc"}');

    await storage.setItem('sb:empty', '');
    assert.equal(await storage.getItem('sb:empty'), '');

    await storage.removeItem('sb:auth/token@1');
    await storage.removeItem('sb:empty');
    assert.equal(await storage.getItem('sb:auth/token@1'), null);
    assert.equal(await storage.getItem('sb:empty'), null);
    assert.equal(store.size, 0);
  });

  it('chunks large valid multilingual Unicode payloads safely within configured chunk bytes', async () => {
    const { driver, store } = createMockSecureStoreDriver({ maxValueBytes: 2048 });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(driver, {
      generateId: () => `gen_${++genCounter}`,
    });

    // Mix ASCII, Devanagari (3-byte UTF-8), Tamil (3-byte UTF-8), Bengali (3-byte UTF-8),
    // and 4-byte emoji surrogate pairs (🏠, 🔐).
    const multilingualSample = 'रमेश कुमार · தமிழ் · বাংলা · 🏠🔐 ';
    assert.equal(multilingualSample.includes('\uFFFD'), false);

    const largePayload = JSON.stringify({
      access_token: 'x'.repeat(2400),
      refresh_token: 'y'.repeat(1800),
      user: {
        name: multilingualSample.repeat(40),
      },
    });
    assert.ok(Buffer.byteLength(largePayload, 'utf8') > DEFAULT_SECURE_STORE_CHUNK_BYTES * 2);

    const chunks = splitUtf8Chunks(largePayload, DEFAULT_SECURE_STORE_CHUNK_BYTES);
    assert.ok(chunks.length >= 3);
    for (const chunk of chunks) {
      assert.ok(Buffer.byteLength(chunk, 'utf8') <= DEFAULT_SECURE_STORE_CHUNK_BYTES);
      assert.equal(chunk.includes('\uFFFD'), false);
      // Verify no unpaired high surrogate at end or unpaired low surrogate at start of chunk.
      assert.equal(/[\uD800-\uDBFF]$/.test(chunk), false);
      assert.equal(/^[\uDC00-\uDFFF]/.test(chunk), false);
    }

    await storage.setItem('sb-test-auth-token', largePayload);
    const firstGenSize = store.size;
    assert.equal(firstGenSize, chunks.length + 1);
    assert.equal(await storage.getItem('sb-test-auth-token'), largePayload);

    // Overwrite with a smaller payload; verify stale chunks from generation 1 are removed.
    const smallPayload = '{"access_token":"short"}';
    await storage.setItem('sb-test-auth-token', smallPayload);
    assert.equal(await storage.getItem('sb-test-auth-token'), smallPayload);
    assert.equal(store.size, 2);

    await storage.removeItem('sb-test-auth-token');
    assert.equal(await storage.getItem('sb-test-auth-token'), null);
    assert.equal(store.size, 0);
  });

  it('generates distinct CSPRNG-backed generation IDs without explicit override', async () => {
    const mock = createMockSecureStoreDriver();
    const storage = createChunkedSecureStorage(mock.driver);

    await storage.setItem('sb-gen-check', 'payload-1');
    const firstManifestRaw = [...mock.store.entries()].find(([k]) => k.includes('_m_'))?.[1];
    assert.ok(firstManifestRaw);
    const gen1 = (JSON.parse(firstManifestRaw) as { gen: string }).gen;

    await storage.setItem('sb-gen-check', 'payload-2');
    const secondManifestRaw = [...mock.store.entries()].find(([k]) => k.includes('_m_'))?.[1];
    assert.ok(secondManifestRaw);
    const gen2 = (JSON.parse(secondManifestRaw) as { gen: string }).gen;

    assert.notEqual(gen1, gen2);
    assert.match(gen1, /^[A-Za-z0-9_-]{8,128}$/);
    assert.match(gen2, /^[A-Za-z0-9_-]{8,128}$/);
    assert.equal(await storage.getItem('sb-gen-check'), 'payload-2');
  });

  it('rejects malformed, negative, fractional, and excessive manifest chunk counts without unbounded loops', async () => {
    const mock = createMockSecureStoreDriver();
    const storage = createChunkedSecureStorage(mock.driver, {
      maxChunks: 8,
      generateId: () => 'g_seed',
    });

    await storage.setItem('sb-manifest-check', 'seed');
    const manifestKey = [...mock.store.keys()].find((k) => k.includes('_m_'))!;
    assert.ok(manifestKey);

    const invalidManifests = [
      '{not-json',
      '[]',
      JSON.stringify({ v: 2, gen: 'g_seed', count: 1 }),
      JSON.stringify({ v: 1, gen: 'bad/gen', count: 1 }),
      JSON.stringify({ v: 1, gen: 'g_seed', count: -1 }),
      JSON.stringify({ v: 1, gen: 'g_seed', count: 1.5 }),
      JSON.stringify({ v: 1, gen: 'g_seed', count: 9999999 }),
      JSON.stringify({ v: 1, gen: 'g_seed', count: 9 }),
    ];

    for (const badManifest of invalidManifests) {
      mock.store.set(manifestKey, badManifest);
      mock.resetCounters();
      assert.equal(await storage.getItem('sb-manifest-check'), null);
      // Bounded to a single manifest read — must never loop over invalid/excessive count.
      assert.equal(mock.getStats().getCalls, 1);
      assert.equal(mock.store.has(manifestKey), false);
    }

    // Reject payloads exceeding maxChunks before writing any chunk.
    mock.resetCounters();
    await assert.rejects(
      () => storage.setItem('sb-too-large', 'a'.repeat(DEFAULT_SECURE_STORE_CHUNK_BYTES * 9)),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_WRITE_FAILED'
    );
    assert.equal(mock.getStats().setCalls, 0);
    assert.ok(DEFAULT_MAX_SECURE_STORE_CHUNKS >= 8);
  });

  it('handles ambiguous manifest commit when setItemAsync throws after persisting manifest', async () => {
    let throwManifestAfterPersist = false;
    const mock = createMockSecureStoreDriver({
      async onSet({ key, value, store }) {
        if (throwManifestAfterPersist && key.includes('_m_')) {
          store.set(key, value);
          throw new Error('Simulated ambiguous timeout after manifest commit');
        }
      },
    });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      maxChunkBytes: 64,
      generateId: () => `gen_${++genCounter}`,
    });

    // Seed generation 1 (3 chunks + 1 manifest = 4 entries).
    const initialValue = 'A'.repeat(160);
    await storage.setItem('sb-ambiguous', initialValue);
    assert.equal(await storage.getItem('sb-ambiguous'), initialValue);

    // Trigger fault on generation 2 manifest write AFTER manifest is persisted.
    throwManifestAfterPersist = true;
    const nextValue = 'B'.repeat(200);
    await assert.rejects(
      () => storage.setItem('sb-ambiguous', nextValue),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_WRITE_FAILED'
    );
    throwManifestAfterPersist = false;

    // Because gen_2 WAS confirmed committed, gen_2 chunks must NOT be deleted and
    // gen_1 stale chunks are cleaned up; reading returns the complete new session.
    assert.equal(await storage.getItem('sb-ambiguous'), nextValue);
    const remainingKeys = [...mock.store.keys()];
    assert.equal(remainingKeys.some((k) => k.includes('gen_1')), false);
    assert.equal(remainingKeys.some((k) => k.includes('gen_2')), true);
  });

  it('rolls back uncommitted chunks when manifest commit fails before persisting', async () => {
    let throwManifestBeforePersist = false;
    const mock = createMockSecureStoreDriver({
      async onSet({ key }) {
        if (throwManifestBeforePersist && key.includes('_m_')) {
          throw new Error('Simulated manifest write rejection before commit');
        }
      },
    });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      maxChunkBytes: 64,
      generateId: () => `gen_${++genCounter}`,
    });

    const initialValue = 'C'.repeat(150);
    await storage.setItem('sb-ambiguous-pre', initialValue);

    throwManifestBeforePersist = true;
    await assert.rejects(
      () => storage.setItem('sb-ambiguous-pre', 'D'.repeat(200)),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_WRITE_FAILED'
    );
    throwManifestBeforePersist = false;

    // Manifest stayed at gen_1, uncommitted gen_2 chunks were rolled back cleanly.
    assert.equal(await storage.getItem('sb-ambiguous-pre'), initialValue);
    const remainingKeys = [...mock.store.keys()];
    assert.equal(remainingKeys.some((k) => k.includes('gen_2')), false);
  });

  it('preserves potentially referenced chunks when manifest commit and post-failure inspection both error', async () => {
    let injectUndeterminedCommit = false;
    let failInspectAfterCommit = false;
    const mock = createMockSecureStoreDriver({
      async onSet({ key, value, store }) {
        if (injectUndeterminedCommit && key.includes('_m_')) {
          // Persisted on keystore side, yet throws back to JS AND makes next manifest read fail.
          store.set(key, value);
          failInspectAfterCommit = true;
          throw new Error('Ambiguous keystore error on commit');
        }
      },
      async onGet({ key }) {
        if (failInspectAfterCommit && key.includes('_m_')) {
          throw new Error('Inspection read failed immediately after ambiguous commit');
        }
      },
    });

    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      maxChunkBytes: 64,
      generateId: () => `gen_${++genCounter}`,
    });

    const initialValue = 'E'.repeat(150);
    await storage.setItem('sb-undetermined', initialValue);

    injectUndeterminedCommit = true;
    const nextValue = 'F'.repeat(200);
    await assert.rejects(
      () => storage.setItem('sb-undetermined', nextValue),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_WRITE_FAILED'
    );
    injectUndeterminedCommit = false;
    failInspectAfterCommit = false;

    // Neither generation's chunks were deleted while state was undetermined,
    // preventing a dangling manifest once keystore reads recover.
    assert.equal(await storage.getItem('sb-undetermined'), nextValue);
  });

  it('preserves prior committed session and rolls back partial chunks on interrupted write', async () => {
    const mock = createMockSecureStoreDriver({ maxValueBytes: 2048, failOnSetCall: 4 });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      generateId: () => `g${++genCounter}`,
    });

    await storage.setItem('sb-session', '{"access_token":"initial_valid"}');
    assert.equal(mock.store.size, 2);

    const largeUpdate = 'z'.repeat(4200);
    await assert.rejects(
      () => storage.setItem('sb-session', largeUpdate),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_WRITE_FAILED'
    );

    assert.equal(await storage.getItem('sb-session'), '{"access_token":"initial_valid"}');
    assert.equal(mock.store.size, 2);
  });

  it('cleans up broken partial state and handles cleanup failures safely', async () => {
    let failDeletes = false;
    const mock = createMockSecureStoreDriver({
      maxValueBytes: 2048,
      async onDelete() {
        if (failDeletes) {
          throw new Error('Simulated delete failure');
        }
      },
    });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      generateId: () => `g${++genCounter}`,
    });

    await storage.setItem('sb-corrupt', 'a'.repeat(4000));
    const chunkKeys = [...mock.store.keys()].filter((k) => k.includes('_c_'));
    assert.ok(chunkKeys.length >= 3);

    // External deletion of one chunk must never return partial session data.
    mock.store.delete(chunkKeys[1]);
    assert.equal(await storage.getItem('sb-corrupt'), null);
    assert.equal(mock.store.size, 0);

    // Corrupt manifest cleanup failure on read must still safely return null.
    await storage.setItem('sb-cleanup', 'first-valid');
    const manifestKey = [...mock.store.keys()].find((k) => k.includes('_m_'))!;
    mock.store.set(manifestKey, 'corrupt-json');
    failDeletes = true;
    assert.equal(await storage.getItem('sb-cleanup'), null);
    failDeletes = false;

    // Stale chunk cleanup failure after successful setItem commit must keep new session intact.
    await storage.setItem('sb-cleanup', 'v1-data');
    failDeletes = true;
    await storage.setItem('sb-cleanup', 'v2-data');
    failDeletes = false;
    assert.equal(await storage.getItem('sb-cleanup'), 'v2-data');

    // removeItem must NOT silently swallow deletion errors.
    failDeletes = true;
    await assert.rejects(
      () => storage.removeItem('sb-cleanup'),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_REMOVE_FAILED'
    );
    failDeletes = false;
  });

  it('propagates SecureStore unavailability errors instead of falling back to plaintext', async () => {
    const mock = createMockSecureStoreDriver({ available: false });
    const storage = createChunkedSecureStorage(mock.driver);

    await assert.rejects(
      () => storage.setItem('sb-session', 'value'),
      (err: unknown) =>
        err instanceof SecureSessionStorageError && err.code === 'STORAGE_UNAVAILABLE'
    );
  });

  it('serializes concurrent set, get, and remove operations on the same key cleanly', async () => {
    const mock = createMockSecureStoreDriver({ delayMs: 2 });
    let genCounter = 0;
    const storage = createChunkedSecureStorage(mock.driver, {
      generateId: () => `seq_${++genCounter}`,
    });

    const p1 = storage.setItem('sb-concurrent', 'first');
    const g1 = storage.getItem('sb-concurrent');
    const p2 = storage.setItem('sb-concurrent', 'second');
    const r1 = storage.removeItem('sb-concurrent');
    const g2 = storage.getItem('sb-concurrent');
    const p3 = storage.setItem('sb-concurrent', 'third');
    const g3 = storage.getItem('sb-concurrent');

    const [, readAfterFirst, , , readAfterRemove, , readAfterThird] =
      await Promise.all([p1, g1, p2, r1, g2, p3, g3]);

    assert.equal(readAfterFirst, 'first');
    assert.equal(readAfterRemove, null);
    assert.equal(readAfterThird, 'third');
    assert.equal(await storage.getItem('sb-concurrent'), 'third');
  });

  it('provides SSR-safe no-op and browser localStorage adapters for web', async () => {
    const ssrStorage = createWebSessionStorage(null);
    assert.equal(ssrStorage.isServer, true);
    await ssrStorage.setItem('k', 'v');
    assert.equal(await ssrStorage.getItem('k'), null);

    const mem = new Map<string, string>();
    const webStorage = createWebSessionStorage({
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
      removeItem: (k) => {
        mem.delete(k);
      },
    });
    assert.equal(webStorage.isServer, false);
    await webStorage.setItem('k', 'v');
    assert.equal(await webStorage.getItem('k'), 'v');
    await webStorage.removeItem('k');
    assert.equal(await webStorage.getItem('k'), null);
  });
});

describe('Stage 07C Supabase Client Initialization & AppState Lifecycle', () => {
  it('fails gracefully when configuration is missing and throws typed error on strict accessor', () => {
    const mock = createMockSecureStoreDriver();
    const registry = createSupabaseClientRegistry({
      readEnv: () => ({}),
      createStorage: () => createChunkedSecureStorage(mock.driver),
    });

    const initResult = registry.initialize();
    assert.equal(initResult.ok, false);
    assert.equal(registry.getClientOrNull(), null);
    assert.throws(
      () => registry.getClient(),
      (err: unknown) => err instanceof SupabaseConfigurationError && err.issues.length === 2
    );
  });

  it('initializes one singleton client with one shared storage adapter and attaches once', () => {
    const mock = createMockSecureStoreDriver();
    const sharedStorage = createChunkedSecureStorage(mock.driver);
    let createStorageCalls = 0;
    const anonJwt = makeFakeJwtWithRole('anon');

    let listener: ((state: NativeAppStateStatus) => void) | null = null;
    let addListenerCalls = 0;
    let removeListenerCalls = 0;

    const fakeAppState: AppStateAdapter = {
      currentState: 'active',
      addEventListener(_type, cb): AppStateSubscriptionLike {
        addListenerCalls += 1;
        listener = cb;
        return {
          remove() {
            removeListenerCalls += 1;
            listener = null;
          },
        };
      },
    };

    const lifecycle = createSupabaseAppStateLifecycleController(fakeAppState, true);

    const registry = createSupabaseClientRegistry({
      readEnv: () => ({
        EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: anonJwt,
      }),
      createStorage: () => {
        createStorageCalls += 1;
        return sharedStorage;
      },
      attachLifecycle: (client) => lifecycle.attach(client),
      detachLifecycle: () => lifecycle.detach(),
    });

    const first = registry.initialize();
    const second = registry.initialize();

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(createStorageCalls, 1);
    if (first.ok && second.ok) {
      assert.equal(first.client, second.client);
      assert.equal(registry.getClient(), first.client);
      assert.equal(registry.getClientOrNull(), first.client);
    }

    assert.equal(addListenerCalls, 1);
    assert.equal(lifecycle.isAttached(), true);

    if (first.ok) {
      lifecycle.attach(first.client);
      assert.equal(addListenerCalls, 1);
    }

    assert.ok(listener !== null);
    registry.reset();
    assert.equal(removeListenerCalls, 1);
    assert.equal(lifecycle.isAttached(), false);

    const directClient = createConfiguredSupabaseClient({
      url: 'https://example.supabase.co',
      anonKey: anonJwt,
      storage: sharedStorage,
    });
    assert.equal(typeof directClient.auth.getSession, 'function');
  });

  it('serializes rapid active/background AppState transitions without overlap', async () => {
    let listener: ((state: NativeAppStateStatus) => void) | null = null;
    const fakeAppState: AppStateAdapter = {
      currentState: 'active',
      addEventListener(_type, cb): AppStateSubscriptionLike {
        listener = cb;
        return {
          remove() {
            listener = null;
          },
        };
      },
    };

    const events: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    let isRefreshActive = false;
    const startStarted = createDeferred();
    const startGate = createDeferred();

    const fakeClient: AutoRefreshClient = {
      auth: {
        async startAutoRefresh() {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          events.push('start:begin');
          startStarted.resolve();
          await startGate.promise;
          isRefreshActive = true;
          events.push('start:end');
          inFlight -= 1;
        },
        async stopAutoRefresh() {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          events.push('stop:begin');
          await waitTick(1);
          isRefreshActive = false;
          events.push('stop:end');
          inFlight -= 1;
        },
      },
    };

    const lifecycle = createSupabaseAppStateLifecycleController(fakeAppState, true);
    lifecycle.attach(fakeClient);
    assert.ok(listener !== null);

    // Wait until initial startAutoRefresh() is genuinely in-flight before firing rapid transitions.
    await startStarted.promise;

    const emit = listener as (state: NativeAppStateStatus) => void;
    emit('background');
    emit('active');
    emit('background');

    // Release initial startAutoRefresh().
    startGate.resolve();
    await lifecycle.flush();

    assert.equal(maxInFlight, 1);
    assert.equal(isRefreshActive, false);
    assert.deepEqual(events, [
      'start:begin',
      'start:end',
      'stop:begin',
      'stop:end',
    ]);

    // Rapid transition ending in 'active' leaves refresh active.
    emit('active');
    emit('background');
    emit('active');
    await lifecycle.flush();

    assert.equal(maxInFlight, 1);
    assert.equal(isRefreshActive, true);

    lifecycle.detach();
    await lifecycle.flush();
    assert.equal(isRefreshActive, false);
  });

  it('handles repeated attachment, client replacement, detach, and non-native mode cleanly', async () => {
    let listener: ((state: NativeAppStateStatus) => void) | null = null;
    let addCount = 0;
    let removeCount = 0;

    const fakeAppState: AppStateAdapter = {
      currentState: 'active',
      addEventListener(_type, cb): AppStateSubscriptionLike {
        addCount += 1;
        listener = cb;
        return {
          remove() {
            removeCount += 1;
            listener = null;
          },
        };
      },
    };

    const makeTrackedClient = () => {
      const startGate = createDeferred();
      let active = false;
      let starts = 0;
      let stops = 0;
      const client: AutoRefreshClient = {
        auth: {
          async startAutoRefresh() {
            starts += 1;
            await startGate.promise;
            active = true;
          },
          async stopAutoRefresh() {
            stops += 1;
            await waitTick(1);
            active = false;
          },
        },
      };
      return {
        client,
        startGate,
        getState: () => ({ active, starts, stops }),
      };
    };

    // Non-native platform attaches zero listeners.
    const webLifecycle = createSupabaseAppStateLifecycleController(fakeAppState, false);
    const cWeb = makeTrackedClient();
    webLifecycle.attach(cWeb.client);
    assert.equal(addCount, 0);
    assert.equal(webLifecycle.isAttached(), false);

    // Native repeated attach creates only one listener.
    const nativeLifecycle = createSupabaseAppStateLifecycleController(fakeAppState, true);
    const c1 = makeTrackedClient();
    const detach1 = nativeLifecycle.attach(c1.client);
    const detach1Again = nativeLifecycle.attach(c1.client);
    assert.equal(detach1, detach1Again);
    assert.equal(addCount, 1);
    assert.equal(nativeLifecycle.isAttached(), true);

    // Replace client1 with client2 while client1's startAutoRefresh() is still pending.
    const c2 = makeTrackedClient();
    nativeLifecycle.attach(c2.client);
    assert.equal(removeCount, 1);
    assert.equal(addCount, 2);

    c1.startGate.resolve();
    c2.startGate.resolve();
    await nativeLifecycle.flush();

    assert.equal(c1.getState().active, false);
    assert.ok(c1.getState().stops >= 1);
    assert.equal(c2.getState().active, true);

    // Detach removes listener and stops active client2.
    const prevListener = listener as ((state: NativeAppStateStatus) => void) | null;
    assert.ok(prevListener !== null);
    nativeLifecycle.detach();
    await nativeLifecycle.flush();
    assert.equal(removeCount, 2);
    assert.equal(nativeLifecycle.isAttached(), false);
    assert.equal(c2.getState().active, false);

    // Even if a stale callback reference fires post-detach, client2 stays stopped.
    prevListener('active');
    await nativeLifecycle.flush();
    assert.equal(c2.getState().active, false);
  });
});
