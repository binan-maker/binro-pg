import {
  ALL_APP_LAUNCH_EVENT_NAMES,
  appendAnalyticsEvent,
  computeAppLaunchMetrics,
  createEmptyAnalyticsStore,
  hashUserKeyFallback,
  sanitizeAnalyticsStore,
  sanitizeReasonCode,
  type AppLaunchEventRecord,
} from '../src/lib/launch-analytics-core';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${message}. Expected ${String(expected)}, got ${String(actual)}`);
  }
}

// 1. Verify all 12 required lifecycle event names exist
const requiredEvents = [
  'app_launch',
  'splash_screen_shown',
  'app_initialization_started',
  'session_check_started',
  'session_restored',
  'authentication_success',
  'authentication_failed',
  'home_loading_started',
  'home_screen_ready',
  'app_launch_failed',
  'app_backgrounded',
  'app_foregrounded',
];
assertEqual(ALL_APP_LAUNCH_EVENT_NAMES.length, 12, 'Should define all 12 lifecycle events');
for (const name of requiredEvents) {
  assert(
    ALL_APP_LAUNCH_EVENT_NAMES.includes(name as (typeof ALL_APP_LAUNCH_EVENT_NAMES)[number]),
    `Missing required event: ${name}`
  );
}

// 2. Non-sensitive identifier hashing & reason sanitization
const keyA1 = hashUserKeyFallback('auth-user-123');
const keyA2 = hashUserKeyFallback('auth-user-123');
const keyB = hashUserKeyFallback('auth-user-456');
assertEqual(keyA1, keyA2, 'User key hash must be stable across calls');
assert(keyA1 !== keyB, 'Distinct users must produce distinct keys');
assert(keyA1.startsWith('u_') && !keyA1.includes('123'), 'User key must not expose raw user ID');
assertEqual(sanitizeReasonCode('Session Restore Error! token=abc'), 'session_restore_error_token_abc', 'Reason code sanitized');

// 3. Idempotent queue append prevents duplicate eventIds
const baseStore = createEmptyAnalyticsStore('d_device_1');
const sampleEvent: AppLaunchEventRecord = {
  eventId: 'lnch_1:app_launch:1',
  launchId: 'lnch_1',
  eventName: 'app_launch',
  deviceKey: 'd_device_1',
  userKey: null,
  isAuthenticated: false,
  isReturningUser: false,
  platform: 'android',
  appVersion: '1.0.0',
  durationMs: null,
  splashDurationMs: null,
  authDurationMs: null,
  homeLoadDurationMs: null,
  failureStage: null,
  reasonCode: null,
  occurredAt: '2026-12-30T10:00:00.000Z',
};
const firstAppend = appendAnalyticsEvent(baseStore, sampleEvent);
assert(firstAppend.added, 'First append should add event');
const dupAppend = appendAnalyticsEvent(firstAppend.store, sampleEvent);
assert(!dupAppend.added, 'Duplicate eventId must be ignored');
assertEqual(dupAppend.store.pendingQueue.length, 1, 'Pending queue must not duplicate');
assertEqual(dupAppend.store.history.length, 1, 'History must not duplicate');

// Store sanitizer strips invalid entries safely
const sanitizedStore = sanitizeAnalyticsStore({
  ...dupAppend.store,
  history: [...dupAppend.store.history, { eventId: 'bad' }],
});
assert(sanitizedStore !== null && sanitizedStore.history.length === 1, 'Invalid event records stripped');

// 4. Compute all 12 metrics accurately across returning, first-time, logged-out, and failed launches
const nowMs = Date.parse('2026-12-31T12:00:00.000Z');
const iso = (daysAgo: number, extraMs = 0) =>
  new Date(nowMs - daysAgo * 24 * 60 * 60 * 1000 + extraMs).toISOString();

const user1 = hashUserKeyFallback('user-1'); // Returning user (visited 40 days ago AND today)
const user2 = hashUserKeyFallback('user-2'); // First-time user (visited 3 days ago)
const user3 = hashUserKeyFallback('user-3'); // Logged-in user who stopped before Home (profile error)

const events: AppLaunchEventRecord[] = [
  // User 1 historical launch (40 days ago -> outside 30-day window, marks user1 as returning)
  {
    ...sampleEvent,
    eventId: 'l_old:app_launch:1',
    launchId: 'l_old',
    eventName: 'app_launch',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    occurredAt: iso(40),
  },
  {
    ...sampleEvent,
    eventId: 'l_old:home:2',
    launchId: 'l_old',
    eventName: 'home_screen_ready',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    durationMs: 2000,
    splashDurationMs: 500,
    authDurationMs: 400,
    homeLoadDurationMs: 300,
    occurredAt: iso(40, 2000),
  },

  // User 1 launch today (reaches Home, returning)
  {
    ...sampleEvent,
    eventId: 'l_u1_a:launch',
    launchId: 'l_u1_a',
    eventName: 'app_launch',
    deviceKey: 'd_u1',
    occurredAt: iso(0, -10000),
  },
  {
    ...sampleEvent,
    eventId: 'l_u1_a:restored',
    launchId: 'l_u1_a',
    eventName: 'session_restored',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    authDurationMs: 300,
    occurredAt: iso(0, -9000),
  },
  {
    ...sampleEvent,
    eventId: 'l_u1_a:home',
    launchId: 'l_u1_a',
    eventName: 'home_screen_ready',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    durationMs: 1800,
    splashDurationMs: 600,
    authDurationMs: 300,
    homeLoadDurationMs: 400,
    occurredAt: iso(0, -8200),
  },
  // Duplicate eventId (must not double-count!)
  {
    ...sampleEvent,
    eventId: 'l_u1_a:home',
    launchId: 'l_u1_a',
    eventName: 'home_screen_ready',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    durationMs: 1800,
    splashDurationMs: 600,
    authDurationMs: 300,
    homeLoadDurationMs: 400,
    occurredAt: iso(0, -8200),
  },

  // User 1 second launch today (same unique user, increments total launches to 2 for user1)
  {
    ...sampleEvent,
    eventId: 'l_u1_b:launch',
    launchId: 'l_u1_b',
    eventName: 'app_launch',
    deviceKey: 'd_u1',
    occurredAt: iso(0, -5000),
  },
  {
    ...sampleEvent,
    eventId: 'l_u1_b:auth',
    launchId: 'l_u1_b',
    eventName: 'authentication_success',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    authDurationMs: 500,
    occurredAt: iso(0, -4500),
  },
  {
    ...sampleEvent,
    eventId: 'l_u1_b:home',
    launchId: 'l_u1_b',
    eventName: 'home_screen_ready',
    deviceKey: 'd_u1',
    userKey: user1,
    isAuthenticated: true,
    durationMs: 2200,
    splashDurationMs: 800,
    authDurationMs: 500,
    homeLoadDurationMs: 600,
    occurredAt: iso(0, -2800),
  },

  // User 2 first-time launch 3 days ago (WAU & MAU, not DAU)
  {
    ...sampleEvent,
    eventId: 'l_u2:launch',
    launchId: 'l_u2',
    eventName: 'app_launch',
    deviceKey: 'd_u2',
    occurredAt: iso(3),
  },
  {
    ...sampleEvent,
    eventId: 'l_u2:restored',
    launchId: 'l_u2',
    eventName: 'session_restored',
    deviceKey: 'd_u2',
    userKey: user2,
    isAuthenticated: true,
    authDurationMs: 400,
    occurredAt: iso(3, 500),
  },
  {
    ...sampleEvent,
    eventId: 'l_u2:home',
    launchId: 'l_u2',
    eventName: 'home_screen_ready',
    deviceKey: 'd_u2',
    userKey: user2,
    isAuthenticated: true,
    durationMs: 2000,
    splashDurationMs: 700,
    authDurationMs: 400,
    homeLoadDurationMs: 500,
    occurredAt: iso(3, 2000),
  },

  // User 3 logged in 2 days ago, failed before reaching Home
  {
    ...sampleEvent,
    eventId: 'l_u3:launch',
    launchId: 'l_u3',
    eventName: 'app_launch',
    deviceKey: 'd_u3',
    occurredAt: iso(2),
  },
  {
    ...sampleEvent,
    eventId: 'l_u3:restored',
    launchId: 'l_u3',
    eventName: 'session_restored',
    deviceKey: 'd_u3',
    userKey: user3,
    isAuthenticated: true,
    authDurationMs: 400,
    occurredAt: iso(2, 500),
  },
  {
    ...sampleEvent,
    eventId: 'l_u3:fail',
    launchId: 'l_u3',
    eventName: 'app_launch_failed',
    deviceKey: 'd_u3',
    userKey: user3,
    isAuthenticated: true,
    failureStage: 'profile_check',
    reasonCode: 'profile_load_failed',
    occurredAt: iso(2, 900),
  },

  // Logged-out user who saw splash only and failed session restoration (never counted as logged-in!)
  {
    ...sampleEvent,
    eventId: 'l_anon:launch',
    launchId: 'l_anon',
    eventName: 'app_launch',
    deviceKey: 'd_anon_1',
    occurredAt: iso(1),
  },
  {
    ...sampleEvent,
    eventId: 'l_anon:splash',
    launchId: 'l_anon',
    eventName: 'splash_screen_shown',
    deviceKey: 'd_anon_1',
    occurredAt: iso(1, 100),
  },
  {
    ...sampleEvent,
    eventId: 'l_anon:restore_fail',
    launchId: 'l_anon',
    eventName: 'authentication_failed',
    deviceKey: 'd_anon_1',
    failureStage: 'session_restore',
    reasonCode: 'session_restore_error',
    occurredAt: iso(1, 600),
  },
];

const summary = computeAppLaunchMetrics(events, { windowDays: 30, nowMs });

assertEqual(summary.totalUniqueLaunchUsers, 4, 'Unique launch users = u1, u2, u3, anon1');
assertEqual(summary.totalAppLaunches, 5, 'Total launches inside 30d window = 5');
assertEqual(summary.uniqueLoggedInUsers, 3, 'Logged-in users = u1, u2, u3');
assertEqual(summary.uniqueLoggedInUsersReachedHome, 2, 'Logged-in Home-ready users = u1, u2');
assertEqual(summary.usersDidNotReachHome, 2, 'Users who did not reach Home = u3, anon1');
assertEqual(summary.launchesDidNotReachHome, 2, 'Launches that did not reach Home = 2');
assertEqual(summary.failedSessionRestorations, 1, 'Failed session restorations = 1');
assertEqual(summary.totalAuthFailures, 1, 'Total auth failures = 1');
assertEqual(summary.avgLaunchToHomeMs, 2000, 'Avg launch to Home = (1800+2200+2000)/3');
assertEqual(summary.avgSplashDurationMs, 700, 'Avg splash = (600+800+700)/3');
assertEqual(summary.avgAuthDurationMs, 400, 'Avg auth = (300+500+400+400)/4');
assertEqual(summary.avgHomeLoadDurationMs, 500, 'Avg Home load = (400+600+500)/3');
assertEqual(summary.dau, 1, 'DAU = u1 only');
assertEqual(summary.wau, 2, 'WAU = u1, u2');
assertEqual(summary.mau, 2, 'MAU = u1, u2');
assertEqual(summary.returningUsers, 1, 'Returning Home users = u1');
assertEqual(summary.firstTimeUsers, 1, 'First-time Home users = u2');

console.log('ALL launch-analytics tests passed!');
