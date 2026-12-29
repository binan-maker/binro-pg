import type { SupabaseClient } from '@supabase/supabase-js';

import {
  extractIndianPhoneDigits,
  filterPhoneInput,
  getVerifiedFirstName,
  isProfileComplete,
  mapProfileErrorMessage,
  resolveAppGateState,
  validateOnboardingForm,
  type UserProfile,
} from '../src/lib/onboarding';
import {
  COMPLETE_ONBOARDING_RPC,
  fetchOwnUserProfile,
  saveOwnOnboardingProfile,
} from '../src/lib/profile';

type TestCase = {
  name: string;
  run: () => void | Promise<void>;
};

const tests: TestCase[] = [];

function test(name: string, run: () => void | Promise<void>) {
  tests.push({ name, run });
}

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertTrue(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    user_id: 'user-a',
    first_name: 'Aarav',
    middle_name: null,
    last_name: 'Sharma',
    phone_number: '+919876543210',
    onboarding_completed: true,
    created_at: '2026-12-28T00:00:00.000Z',
    updated_at: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
}

type MockDbConfig = {
  authUserId?: string | null;
  authUserSequence?: (string | null)[];
  authError?: { message: string; code?: string } | null;
  selectRow?: UserProfile | null;
  selectError?: { message: string; code?: string } | null;
  rpcRow?: UserProfile | UserProfile[] | null;
  rpcError?: { message: string; code?: string } | null;
  onRpc?: (fnName: string, args: Record<string, unknown>) => void;
  onDirectWrite?: (method: 'insert' | 'update' | 'delete', payload?: unknown) => void;
};

function createMockSupabase(config: MockDbConfig): SupabaseClient {
  let getUserCalls = 0;

  const client = {
    auth: {
      async getUser() {
        const idx = getUserCalls;
        getUserCalls += 1;
        if (config.authError) {
          return { data: { user: null }, error: config.authError };
        }
        const uid = config.authUserSequence
          ? (config.authUserSequence[Math.min(idx, config.authUserSequence.length - 1)] ?? null)
          : (config.authUserId ?? null);
        if (!uid) {
          return { data: { user: null }, error: null };
        }
        return { data: { user: { id: uid } }, error: null };
      },
    },
    async rpc(fnName: string, args: Record<string, unknown>) {
      config.onRpc?.(fnName, args);
      if (config.rpcError) {
        return { data: null, error: config.rpcError };
      }
      if (config.rpcRow !== undefined) {
        return { data: config.rpcRow, error: null };
      }
      return {
        data: makeProfile({
          user_id: String(config.authUserId ?? 'user-a'),
          first_name: String(args.p_first_name ?? ''),
          middle_name: (args.p_middle_name as string | null) ?? null,
          last_name: (args.p_last_name as string | null) ?? null,
          phone_number: String(args.p_phone_number ?? ''),
          onboarding_completed: true,
        }),
        error: null,
      };
    },
    from(_table: string) {
      return {
        select(_columns: string) {
          const chain = {
            eq(_col: string, _val: unknown) {
              return chain;
            },
            async maybeSingle() {
              if (config.selectError) {
                return { data: null, error: config.selectError };
              }
              return { data: config.selectRow ?? null, error: null };
            },
          };
          return chain;
        },
        insert(payload: Record<string, unknown>) {
          config.onDirectWrite?.('insert', payload);
          throw new Error('Client onboarding must not call direct table insert.');
        },
        update(payload: Record<string, unknown>) {
          config.onDirectWrite?.('update', payload);
          throw new Error('Client onboarding must not call direct table update.');
        },
        delete() {
          config.onDirectWrite?.('delete');
          throw new Error('Client onboarding must not call direct table delete.');
        },
      };
    },
  };

  return client as unknown as SupabaseClient;
}

// --- Validation Tests ---

test('accepts valid required fields with empty optional middle and last name', () => {
  const result = validateOnboardingForm({
    firstName: '  Riya  ',
    middleName: '   ',
    lastName: '',
    phoneNumber: '9876543210',
  });
  assertTrue(result.valid, 'Expected valid result');
  if (result.valid) {
    assertEqual(result.data.first_name, 'Riya');
    assertEqual(result.data.middle_name, null);
    assertEqual(result.data.last_name, null);
    assertEqual(result.data.phone_number, '+919876543210');
  }
});

test('accepts valid full name with trimmed values', () => {
  const result = validateOnboardingForm({
    firstName: '  Vikram ',
    middleName: ' Pratap ',
    lastName: ' Singh ',
    phoneNumber: '9123456789',
  });
  assertTrue(result.valid, 'Expected valid result');
  if (result.valid) {
    assertEqual(result.data.first_name, 'Vikram');
    assertEqual(result.data.middle_name, 'Pratap');
    assertEqual(result.data.last_name, 'Singh');
    assertEqual(result.data.phone_number, '+919123456789');
  }
});

test('rejects empty, whitespace-only, and over-length first names', () => {
  for (const firstName of ['', '   ', '\t\n', 'A'.repeat(101)]) {
    const result = validateOnboardingForm({
      firstName,
      middleName: '',
      lastName: '',
      phoneNumber: '9876543210',
    });
    assertTrue(!result.valid, 'Expected invalid result');
    assertTrue(Boolean(result.errors.firstName), 'Expected firstName error');
  }
});

test('rejects empty, short, long, and non-digit phone numbers', () => {
  for (const [phoneNumber, expected] of [
    ['', 'Phone number is required.'],
    ['987654321', 'Please enter a valid 10-digit phone number.'],
    ['98765432101', 'Please enter a valid 10-digit phone number.'],
    ['98765abcde', 'Phone number must contain only digits (0-9).'],
    ['+9198765432', 'Phone number must contain only digits (0-9).'],
    ['98765-4321', 'Phone number must contain only digits (0-9).'],
    ['98765 4321', 'Phone number must contain only digits (0-9).'],
  ] as const) {
    const result = validateOnboardingForm({
      firstName: 'Aarav',
      middleName: '',
      lastName: '',
      phoneNumber,
    });
    assertTrue(!result.valid, `Expected ${phoneNumber} to fail validation`);
    assertEqual(result.errors.phoneNumber, expected);
  }
});

test('filterPhoneInput strips invalid chars and flags rejection/overflow', () => {
  const letters = filterPhoneInput('98a76@5');
  assertEqual(letters.digits, '98765');
  assertTrue(letters.rejectedNonDigit, 'Expected rejectedNonDigit=true');
  assertTrue(!letters.exceededMaxLength, 'Expected exceededMaxLength=false');

  const overflow = filterPhoneInput('987654321099');
  assertEqual(overflow.digits, '9876543210');
  assertTrue(!overflow.rejectedNonDigit, 'Expected rejectedNonDigit=false');
  assertTrue(overflow.exceededMaxLength, 'Expected exceededMaxLength=true');
});

test('extractIndianPhoneDigits only extracts valid +91 10-digit numbers', () => {
  assertEqual(extractIndianPhoneDigits('+919876543210'), '9876543210');
  assertEqual(extractIndianPhoneDigits('+91123'), '');
  assertEqual(extractIndianPhoneDigits(null), '');
});

// --- Completeness & Ownership Helper Tests ---

test('isProfileComplete validates ownership, flag, first name, and +91 phone', () => {
  assertTrue(isProfileComplete(makeProfile()), 'Valid profile must be complete');
  assertTrue(!isProfileComplete(null), 'Null profile must be incomplete');
  assertTrue(!isProfileComplete(makeProfile({ onboarding_completed: false })), 'Flag false');
  assertTrue(!isProfileComplete(makeProfile({ first_name: '   ' })), 'Blank first name');
  assertTrue(!isProfileComplete(makeProfile({ phone_number: '9876543210' })), 'Missing +91');
  assertTrue(!isProfileComplete(makeProfile({ user_id: '' })), 'Missing user_id');
});

test('getVerifiedFirstName prevents flashing another user name or whitespace', () => {
  const profileA = makeProfile({ user_id: 'user-a', first_name: ' Aarav ' });
  assertEqual(getVerifiedFirstName(profileA, 'user-a'), 'Aarav');
  assertEqual(getVerifiedFirstName(profileA, 'user-b'), null);
  assertEqual(getVerifiedFirstName(profileA, null), null);
  assertEqual(getVerifiedFirstName(null, 'user-a'), null);
  assertEqual(getVerifiedFirstName(makeProfile({ user_id: 'user-a', first_name: '   ' }), 'user-a'), null);
});

// --- Route Protection Tests ---

test('loading and unresolved states never flash Login, Onboarding, or Home', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: false,
      sessionUserId: null,
      profileStatus: 'idle',
      profile: null,
      pathname: '/',
    }),
    'loading'
  );
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'loading',
      profile: null,
      pathname: '/',
    }),
    'loading'
  );
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'idle',
      profile: null,
      pathname: '/finance',
    }),
    'loading'
  );
});

test('new Google account without profile redirects all protected routes to /onboarding', () => {
  const protectedRoutes = [
    '/',
    '/tenants',
    '/property',
    '/finance',
    '/finance/?section=due',
    '/settings',
    '/finance/add-due',
    '/settings/edit-profile',
    '/property/add-room',
    '/tenants/add-tenant',
    '/finance/record-payment',
    '/finance/add-expense',
  ];
  for (const route of protectedRoutes) {
    assertEqual(
      resolveAppGateState({
        isInitialized: true,
        sessionUserId: 'user-a',
        profileStatus: 'ready',
        profile: null,
        pathname: route,
      }),
      'redirect_onboarding',
      `Expected ${route} to redirect to onboarding`
    );
  }
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'ready',
      profile: null,
      pathname: '/onboarding/',
    }),
    'onboarding'
  );
});

test('existing user with incomplete profile is forced back to onboarding', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'ready',
      profile: makeProfile({ onboarding_completed: false }),
      pathname: '/',
    }),
    'redirect_onboarding'
  );
});

test('existing user with complete profile enters Home directly and skips /onboarding', () => {
  const complete = makeProfile();
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'ready',
      profile: complete,
      pathname: '/',
    }),
    'app'
  );
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'ready',
      profile: complete,
      pathname: '/onboarding/?next=%2Ffinance',
    }),
    'redirect_home'
  );
});

test('mismatched profile user_id fails closed and blocks Home access', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-b',
      profileStatus: 'ready',
      profile: makeProfile({ user_id: 'user-a' }),
      pathname: '/',
    }),
    'redirect_onboarding'
  );
});

test('profile fetch error blocks Home access with retryable profile_error state', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: 'user-a',
      profileStatus: 'error',
      profile: null,
      pathname: '/',
    }),
    'profile_error'
  );
});

test('unauthenticated user on / renders login and non-root routes redirect to Login', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: true,
      sessionUserId: null,
      profileStatus: 'idle',
      profile: null,
      pathname: '/',
    }),
    'login'
  );
  for (const route of ['/onboarding', '/finance', '/tenants', '/property', '/settings', '/settings/edit-profile']) {
    assertEqual(
      resolveAppGateState({
        isInitialized: true,
        sessionUserId: null,
        profileStatus: 'idle',
        profile: null,
        pathname: route,
      }),
      'redirect_login',
      `Expected unauthenticated ${route} to redirect to login`
    );
  }
});

test('auth callback routes remain accessible during OAuth handoff', () => {
  assertEqual(
    resolveAppGateState({
      isInitialized: false,
      sessionUserId: null,
      profileStatus: 'idle',
      profile: null,
      pathname: '/auth/callback',
    }),
    'callback'
  );
});

// --- Secure RPC Client Tests (mocked Supabase client; see SQL checks below) ---

test('saveOwnOnboardingProfile calls complete_user_onboarding RPC with NO user_id or onboarding_completed', async () => {
  let capturedFn = '';
  let capturedArgs: Record<string, unknown> | null = null;
  let directWriteCalled = false;
  const savedProfile = makeProfile({
    user_id: 'auth-user-123',
    first_name: 'Ananya',
    middle_name: null,
    last_name: 'Nair',
    phone_number: '+919876501234',
    onboarding_completed: true,
  });

  const mock = createMockSupabase({
    authUserId: 'auth-user-123',
    rpcRow: savedProfile,
    selectRow: savedProfile,
    onRpc(fnName, args) {
      capturedFn = fnName;
      capturedArgs = args;
    },
    onDirectWrite() {
      directWriteCalled = true;
    },
  });

  const result = await saveOwnOnboardingProfile(mock, 'auth-user-123', {
    firstName: '  Ananya ',
    middleName: '   ',
    lastName: ' Nair ',
    phoneNumber: '9876501234',
  });

  assertTrue(result.ok, 'Expected RPC save and verification to succeed');
  assertTrue(!directWriteCalled, 'Must never call direct insert/update/delete from client onboarding');
  assertEqual(capturedFn, COMPLETE_ONBOARDING_RPC);
  assertTrue(capturedArgs !== null, 'Expected RPC args');
  if (capturedArgs) {
    const keys = Object.keys(capturedArgs).sort();
    assertEqual(keys.join(','), 'p_first_name,p_last_name,p_middle_name,p_phone_number');
    assertTrue(!('user_id' in capturedArgs), 'RPC args must never contain user_id');
    assertTrue(!('p_user_id' in capturedArgs), 'RPC args must never contain p_user_id');
    assertTrue(
      !('onboarding_completed' in capturedArgs),
      'RPC args must never contain onboarding_completed'
    );
    assertEqual(capturedArgs['p_first_name'], 'Ananya');
    assertEqual(capturedArgs['p_middle_name'], null);
    assertEqual(capturedArgs['p_last_name'], 'Nair');
    assertEqual(capturedArgs['p_phone_number'], '+919876501234');
  }
});

test('anonymous / unauthenticated user cannot call onboarding RPC', async () => {
  let rpcCalled = false;
  const mock = createMockSupabase({
    authUserId: null,
    onRpc() {
      rpcCalled = true;
    },
  });

  const result = await saveOwnOnboardingProfile(mock, 'user-a', {
    firstName: 'Ananya',
    middleName: '',
    lastName: '',
    phoneNumber: '9876501234',
  });

  assertTrue(!result.ok, 'Unauthenticated user must fail');
  assertTrue(!rpcCalled, 'RPC must not be called without authenticated user');
});

test('saveOwnOnboardingProfile aborts before RPC if active account switched', async () => {
  let rpcCalled = false;
  const mock = createMockSupabase({
    authUserId: 'user-b',
    onRpc() {
      rpcCalled = true;
    },
  });

  const result = await saveOwnOnboardingProfile(mock, 'user-a', {
    firstName: 'Ananya',
    middleName: '',
    lastName: '',
    phoneNumber: '9876501234',
  });

  assertTrue(!result.ok, 'Account switch must abort save');
  assertTrue(!rpcCalled, 'RPC must not run after account mismatch');
});

test('saveOwnOnboardingProfile aborts if account switches during post-RPC verification fetch', async () => {
  const profileA = makeProfile({ user_id: 'user-a' });
  const mock = createMockSupabase({
    authUserSequence: ['user-a', 'user-b'],
    rpcRow: profileA,
    selectRow: profileA,
  });

  const result = await saveOwnOnboardingProfile(mock, 'user-a', {
    firstName: 'Aarav',
    middleName: '',
    lastName: 'Sharma',
    phoneNumber: '9876543210',
  });

  assertTrue(!result.ok, 'Post-RPC account switch must fail verification');
});

test('saveOwnOnboardingProfile rejects RPC returning wrong user_id or incomplete flag', async () => {
  const wrongOwnerMock = createMockSupabase({
    authUserId: 'user-a',
    rpcRow: makeProfile({ user_id: 'user-b', onboarding_completed: true }),
    selectRow: makeProfile({ user_id: 'user-b', onboarding_completed: true }),
  });
  const wrongOwnerResult = await saveOwnOnboardingProfile(wrongOwnerMock, 'user-a', {
    firstName: 'Aarav',
    middleName: '',
    lastName: '',
    phoneNumber: '9876543210',
  });
  assertTrue(!wrongOwnerResult.ok, 'RPC returning wrong user_id must fail');

  const incompleteMock = createMockSupabase({
    authUserId: 'user-a',
    rpcRow: makeProfile({ user_id: 'user-a', onboarding_completed: false }),
    selectRow: makeProfile({ user_id: 'user-a', onboarding_completed: false }),
  });
  const incompleteResult = await saveOwnOnboardingProfile(incompleteMock, 'user-a', {
    firstName: 'Aarav',
    middleName: '',
    lastName: '',
    phoneNumber: '9876543210',
  });
  assertTrue(!incompleteResult.ok, 'RPC returning onboarding_completed=false must fail');
});

test('saveOwnOnboardingProfile fails closed if post-RPC profile verification read fails or mismatches', async () => {
  const profileA = makeProfile({ user_id: 'user-a' });
  const readFailMock = createMockSupabase({
    authUserId: 'user-a',
    rpcRow: profileA,
    selectError: { code: '42501', message: 'permission denied for table profiles' },
  });
  const readFailResult = await saveOwnOnboardingProfile(readFailMock, 'user-a', {
    firstName: 'Aarav',
    middleName: '',
    lastName: 'Sharma',
    phoneNumber: '9876543210',
  });
  assertTrue(!readFailResult.ok, 'Failed post-RPC verification fetch must fail save');

  const mismatchReadMock = createMockSupabase({
    authUserId: 'user-a',
    rpcRow: profileA,
    selectRow: makeProfile({ user_id: 'user-b' }),
  });
  const mismatchResult = await saveOwnOnboardingProfile(mismatchReadMock, 'user-a', {
    firstName: 'Aarav',
    middleName: '',
    lastName: 'Sharma',
    phoneNumber: '9876543210',
  });
  assertTrue(!mismatchResult.ok, 'Mismatched post-RPC verification profile must fail save');
});

test('saveOwnOnboardingProfile preserves already completed profile returned by RPC', async () => {
  const existingComplete = makeProfile({
    user_id: 'user-a',
    first_name: 'OriginalName',
    phone_number: '+919999999999',
  });
  const mock = createMockSupabase({
    authUserId: 'user-a',
    rpcRow: existingComplete,
    selectRow: existingComplete,
  });

  const result = await saveOwnOnboardingProfile(mock, 'user-a', {
    firstName: 'OverwriteAttempt',
    middleName: '',
    lastName: '',
    phoneNumber: '9111111111',
  });

  assertTrue(result.ok, 'Expected completed profile returned cleanly');
  if (result.ok) {
    assertEqual(result.profile.first_name, 'OriginalName');
    assertEqual(result.profile.phone_number, '+919999999999');
  }
});

test('saveOwnOnboardingProfile handles network, RLS, invalid-param (22023), and missing RPC (PGRST202) errors', async () => {
  const cases = [
    { rpcError: { message: 'Failed to fetch' }, expectSubstring: 'Network unavailable' },
    { rpcError: { code: '42501', message: 'permission denied for function complete_user_onboarding' }, expectSubstring: 'permission' },
    { rpcError: { code: '22023', message: 'Phone number must be in +91XXXXXXXXXX format' }, expectSubstring: '10-digit Indian phone number' },
    { rpcError: { code: 'PGRST202', message: 'Could not find the function public.complete_user_onboarding' }, expectSubstring: 'latest security migration' },
  ];

  for (const c of cases) {
    const mock = createMockSupabase({
      authUserId: 'user-a',
      rpcError: c.rpcError,
    });
    const res = await saveOwnOnboardingProfile(mock, 'user-a', {
      firstName: 'Aarav',
      middleName: '',
      lastName: '',
      phoneNumber: '9876543210',
    });
    assertTrue(!res.ok, `Expected error case ${c.expectSubstring} to fail`);
    if (!res.ok) {
      assertTrue(
        res.errorMessage.includes(c.expectSubstring),
        `Expected message containing "${c.expectSubstring}", got "${res.errorMessage}"`
      );
    }
  }
});

test('saveOwnOnboardingProfile rejects invalid fields before calling RPC', async () => {
  let rpcCalled = false;
  const mock = createMockSupabase({
    authUserId: 'user-a',
    onRpc() {
      rpcCalled = true;
    },
  });

  const result = await saveOwnOnboardingProfile(mock, 'user-a', {
    firstName: '   ',
    middleName: '',
    lastName: '',
    phoneNumber: '12345',
  });

  assertTrue(!result.ok, 'Invalid input must fail immediately');
  assertTrue(!rpcCalled, 'RPC must not be called for invalid input');
  if (!result.ok) {
    assertTrue(Boolean(result.fieldErrors?.firstName), 'Expected firstName field error');
    assertTrue(Boolean(result.fieldErrors?.phoneNumber), 'Expected phoneNumber field error');
  }
});

test('fetchOwnUserProfile rejects mismatched profile ownership and RLS errors', async () => {
  const wrongOwnerMock = createMockSupabase({
    authUserId: 'user-b',
    selectRow: makeProfile({ user_id: 'user-a' }),
  });
  const wrongOwnerResult = await fetchOwnUserProfile(wrongOwnerMock, 'user-b');
  assertTrue(!wrongOwnerResult.ok, 'Mismatched profile owner must fail');

  const rlsErrorMock = createMockSupabase({
    authUserId: 'user-b',
    selectError: { code: '42501', message: 'permission denied for table profiles' },
  });
  const rlsResult = await fetchOwnUserProfile(rlsErrorMock, 'user-b');
  assertTrue(!rlsResult.ok, 'RLS read error must fail');
  if (!rlsResult.ok) {
    assertEqual(
      rlsResult.errorMessage,
      mapProfileErrorMessage({ code: '42501', message: 'permission denied' })
    );
  }
});

async function runAll() {
  let passed = 0;
  for (const t of tests) {
    try {
      await t.run();
      passed += 1;
      console.log(`PASS ${t.name}`);
    } catch (err) {
      console.error(`FAIL ${t.name}:`, err instanceof Error ? err.message : err);
      throw err;
    }
  }
  console.log(`\n${passed}/${tests.length} onboarding client & RPC tests passed (mocked Supabase client).`);
}

void runAll();
