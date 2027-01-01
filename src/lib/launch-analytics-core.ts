/**
 * Pure, dependency-free core types, sanitizers, deduplication helpers, and
 * 12-metric aggregation engine for BinRo App Launch & Logged-In User Analytics.
 */

export const LAUNCH_ANALYTICS_STORAGE_FILE = 'binro-app-launch-analytics-v1.json';
export const LAUNCH_ANALYTICS_VERSION = 1;
export const MAX_LOCAL_EVENTS = 500;
export const MAX_FLUSH_BATCH_SIZE = 40;
export const MAX_DURATION_MS = 3_600_000; // 1 hour upper sanity bound

export type AppLaunchEventName =
  | 'app_launch'
  | 'splash_screen_shown'
  | 'app_initialization_started'
  | 'session_check_started'
  | 'session_restored'
  | 'authentication_success'
  | 'authentication_failed'
  | 'home_loading_started'
  | 'home_screen_ready'
  | 'app_launch_failed'
  | 'app_backgrounded'
  | 'app_foregrounded';

export const ALL_APP_LAUNCH_EVENT_NAMES: readonly AppLaunchEventName[] = [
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
] as const;

const VALID_EVENT_NAME_SET = new Set<string>(ALL_APP_LAUNCH_EVENT_NAMES);

export type AnalyticsPlatform = 'android' | 'ios' | 'web' | 'unknown';

export type AnalyticsFailureStage =
  | 'init'
  | 'session_restore'
  | 'sign_in'
  | 'profile_check'
  | 'home'
  | 'config';

export type AppLaunchEventRecord = {
  eventId: string;
  launchId: string;
  eventName: AppLaunchEventName;
  deviceKey: string;
  userKey: string | null;
  isAuthenticated: boolean;
  isReturningUser: boolean;
  platform: AnalyticsPlatform;
  appVersion: string;
  durationMs: number | null;
  splashDurationMs: number | null;
  authDurationMs: number | null;
  homeLoadDurationMs: number | null;
  failureStage: AnalyticsFailureStage | null;
  reasonCode: string | null;
  occurredAt: string;
};

export type PersistedAnalyticsStore = {
  version: typeof LAUNCH_ANALYTICS_VERSION;
  deviceKey: string;
  firstSeenAt: string;
  knownUserKeys: string[];
  /** Events waiting to be sent to Supabase. */
  pendingQueue: AppLaunchEventRecord[];
  /** Bounded recent event history for offline / local metrics inspection. */
  history: AppLaunchEventRecord[];
};

export type AppLaunchMetricsSummary = {
  windowDays: number;
  generatedAt: string;
  /** 1. Total unique users who launched the app */
  totalUniqueLaunchUsers: number;
  /** 2. Total app launches */
  totalAppLaunches: number;
  /** 3. Unique logged-in users who opened the app */
  uniqueLoggedInUsers: number;
  /** 4. Unique logged-in users who successfully reached Home */
  uniqueLoggedInUsersReachedHome: number;
  /** 5. Users who started the app but did not reach Home */
  usersDidNotReachHome: number;
  /** Additional launch-level drop-off count */
  launchesDidNotReachHome: number;
  /** 6. Failed session restorations */
  failedSessionRestorations: number;
  /** Additional total auth failure count */
  totalAuthFailures: number;
  /** 7. Average time from app launch to Home ready (ms) */
  avgLaunchToHomeMs: number | null;
  /** 8. Average splash screen duration (ms) */
  avgSplashDurationMs: number | null;
  /** 9. Average authentication/session restoration duration (ms) */
  avgAuthDurationMs: number | null;
  /** 10. Average Home loading duration (ms) */
  avgHomeLoadDurationMs: number | null;
  /** 11. Daily, weekly, and monthly active logged-in Home users */
  dau: number;
  wau: number;
  mau: number;
  /** 12. Returning vs first-time logged-in users who reached Home */
  returningUsers: number;
  firstTimeUsers: number;
};

export function isValidEventName(name: string): name is AppLaunchEventName {
  return VALID_EVENT_NAME_SET.has(name);
}

export function sanitizeReasonCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || null;
}

export function clampDurationMs(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.min(Math.round(value), MAX_DURATION_MS);
}

export function normalizePlatform(raw: string | null | undefined): AnalyticsPlatform {
  if (raw === 'android' || raw === 'ios' || raw === 'web') {
    return raw;
  }
  return 'unknown';
}

export function normalizeAppVersion(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().slice(0, 32);
  return trimmed || '1.0.0';
}

/**
 * Pure-JS non-cryptographic fallback hash (double 32-bit FNV-1a + mixing) used only
 * when Web Crypto / expo-crypto is unavailable (e.g. Node unit tests). Always produces
 * a stable, non-sensitive hex token with zero PII.
 */
export function hashUserKeyFallback(rawUserId: string): string {
  const input = `binro-analytics:${rawUserId.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x84222325;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    h3.toString(16).padStart(8, '0');
  return `u_${hex}`;
}

export function generateOpaqueId(prefix: string): string {
  const ts = Date.now().toString(36);
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${ts}_${randA}${randB}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 90);
}

export function createEmptyAnalyticsStore(deviceKey: string, nowIso = new Date().toISOString()): PersistedAnalyticsStore {
  return {
    version: LAUNCH_ANALYTICS_VERSION,
    deviceKey,
    firstSeenAt: nowIso,
    knownUserKeys: [],
    pendingQueue: [],
    history: [],
  };
}

function isValidEventRecord(raw: unknown): raw is AppLaunchEventRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.eventId === 'string' &&
    r.eventId.length >= 6 &&
    typeof r.launchId === 'string' &&
    r.launchId.length >= 6 &&
    typeof r.eventName === 'string' &&
    isValidEventName(r.eventName) &&
    typeof r.deviceKey === 'string' &&
    r.deviceKey.length >= 6 &&
    typeof r.occurredAt === 'string' &&
    typeof r.isAuthenticated === 'boolean' &&
    typeof r.isReturningUser === 'boolean'
  );
}

export function sanitizeAnalyticsStore(parsed: unknown): PersistedAnalyticsStore | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const candidate = parsed as Record<string, unknown>;
  if (candidate.version !== LAUNCH_ANALYTICS_VERSION) return null;
  if (typeof candidate.deviceKey !== 'string' || !/^[a-zA-Z0-9_-]{6,96}$/.test(candidate.deviceKey)) {
    return null;
  }

  const pendingQueue = Array.isArray(candidate.pendingQueue)
    ? candidate.pendingQueue.filter(isValidEventRecord).slice(-MAX_LOCAL_EVENTS)
    : [];
  const history = Array.isArray(candidate.history)
    ? candidate.history.filter(isValidEventRecord).slice(-MAX_LOCAL_EVENTS)
    : [];
  const knownUserKeys = Array.isArray(candidate.knownUserKeys)
    ? Array.from(
        new Set(
          candidate.knownUserKeys.filter(
            (v): v is string => typeof v === 'string' && /^u_[a-f0-9]{6,90}$/.test(v)
          )
        )
      ).slice(-200)
    : [];

  return {
    version: LAUNCH_ANALYTICS_VERSION,
    deviceKey: candidate.deviceKey,
    firstSeenAt:
      typeof candidate.firstSeenAt === 'string' ? candidate.firstSeenAt : new Date().toISOString(),
    knownUserKeys,
    pendingQueue,
    history,
  };
}

/**
 * Appends an event to both `pendingQueue` and `history` idempotently by `eventId`,
 * enforcing `MAX_LOCAL_EVENTS` to prevent unbounded storage growth.
 */
export function appendAnalyticsEvent(
  store: PersistedAnalyticsStore,
  event: AppLaunchEventRecord
): { store: PersistedAnalyticsStore; added: boolean } {
  const alreadyInHistory = store.history.some((e) => e.eventId === event.eventId);
  const alreadyInQueue = store.pendingQueue.some((e) => e.eventId === event.eventId);
  if (alreadyInHistory || alreadyInQueue) {
    return { store, added: false };
  }

  const nextKnown =
    event.userKey && !store.knownUserKeys.includes(event.userKey)
      ? [...store.knownUserKeys, event.userKey].slice(-200)
      : store.knownUserKeys;

  return {
    added: true,
    store: {
      ...store,
      knownUserKeys: nextKnown,
      pendingQueue: [...store.pendingQueue, event].slice(-MAX_LOCAL_EVENTS),
      history: [...store.history, event].slice(-MAX_LOCAL_EVENTS),
    },
  };
}

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) sum += v;
  return Math.round(sum / values.length);
}

/**
 * Computes all 12 requested App Launch & Logged-In User Analytics metrics from an
 * event array. Mirrors the exact semantics of `public.get_app_launch_metrics()`.
 */
export function computeAppLaunchMetrics(
  allEvents: readonly AppLaunchEventRecord[],
  options?: { windowDays?: number; nowMs?: number }
): AppLaunchMetricsSummary {
  const windowDays = Math.min(Math.max(Math.round(options?.windowDays ?? 30), 1), 365);
  const nowMs = options?.nowMs ?? Date.now();
  const msPerDay = 24 * 60 * 60 * 1000;
  const windowStartMs = nowMs - windowDays * msPerDay;
  const day1StartMs = nowMs - msPerDay;
  const day7StartMs = nowMs - 7 * msPerDay;
  const day30StartMs = nowMs - 30 * msPerDay;

  // Deduplicate by eventId first so retries never skew counts.
  const seenIds = new Set<string>();
  const deduped: AppLaunchEventRecord[] = [];
  for (const event of allEvents) {
    if (seenIds.has(event.eventId)) continue;
    seenIds.add(event.eventId);
    deduped.push(event);
  }

  // Earliest home_screen_ready timestamp per authenticated user across ALL events.
  const firstHomeByUser = new Map<string, number>();
  const dauUsers = new Set<string>();
  const wauUsers = new Set<string>();
  const mauUsers = new Set<string>();

  for (const event of deduped) {
    const t = Date.parse(event.occurredAt);
    if (!Number.isFinite(t)) continue;

    if (event.eventName === 'home_screen_ready' && event.isAuthenticated && event.userKey) {
      const prev = firstHomeByUser.get(event.userKey);
      if (prev === undefined || t < prev) {
        firstHomeByUser.set(event.userKey, t);
      }
      if (t >= day1StartMs && t <= nowMs) dauUsers.add(event.userKey);
      if (t >= day7StartMs && t <= nowMs) wauUsers.add(event.userKey);
      if (t >= day30StartMs && t <= nowMs) mauUsers.add(event.userKey);
    }
  }

  // Group events inside the selected window by launchId.
  type LaunchAggregate = {
    hasLaunch: boolean;
    hasLoggedIn: boolean;
    hasHomeReady: boolean;
    userKey: string | null;
    deviceKey: string;
    returningFlag: boolean;
  };

  const launches = new Map<string, LaunchAggregate>();
  const launchToHomeDurations: number[] = [];
  const splashDurations: number[] = [];
  const authDurations: number[] = [];
  const homeLoadDurations: number[] = [];
  let failedSessionRestorations = 0;
  let totalAuthFailures = 0;

  for (const event of deduped) {
    const t = Date.parse(event.occurredAt);
    if (!Number.isFinite(t) || t < windowStartMs || t > nowMs) continue;

    let agg = launches.get(event.launchId);
    if (!agg) {
      agg = {
        hasLaunch: false,
        hasLoggedIn: false,
        hasHomeReady: false,
        userKey: null,
        deviceKey: event.deviceKey,
        returningFlag: false,
      };
      launches.set(event.launchId, agg);
    }

    if (event.eventName === 'app_launch') {
      agg.hasLaunch = true;
    }

    if (event.isAuthenticated && event.userKey) {
      agg.userKey = event.userKey;
      if (
        event.eventName === 'session_restored' ||
        event.eventName === 'authentication_success'
      ) {
        agg.hasLoggedIn = true;
      }
      if (event.eventName === 'home_screen_ready') {
        agg.hasHomeReady = true;
        if (event.isReturningUser) {
          agg.returningFlag = true;
        }
      }
    }

    if (event.eventName === 'authentication_failed') {
      totalAuthFailures += 1;
      if (event.failureStage === 'session_restore') {
        failedSessionRestorations += 1;
      }
    }

    if (event.eventName === 'home_screen_ready' && event.durationMs !== null) {
      launchToHomeDurations.push(event.durationMs);
    }
    if (event.splashDurationMs !== null) {
      splashDurations.push(event.splashDurationMs);
    }
    if (
      (event.eventName === 'session_restored' || event.eventName === 'authentication_success') &&
      event.authDurationMs !== null
    ) {
      authDurations.push(event.authDurationMs);
    }
    if (event.eventName === 'home_screen_ready' && event.homeLoadDurationMs !== null) {
      homeLoadDurations.push(event.homeLoadDurationMs);
    }
  }

  const uniqueLaunchActors = new Set<string>();
  const uniqueLoggedInUsers = new Set<string>();
  const uniqueLoggedInHomeUsers = new Set<string>();
  const homeActors = new Set<string>();
  const homeReturningMap = new Map<string, boolean>();
  let totalAppLaunches = 0;
  let launchesDidNotReachHome = 0;

  for (const agg of launches.values()) {
    const actorKey = agg.userKey ?? agg.deviceKey;
    if (agg.hasLaunch) {
      totalAppLaunches += 1;
      uniqueLaunchActors.add(actorKey);
      if (!agg.hasHomeReady) {
        launchesDidNotReachHome += 1;
      }
    }
    if (agg.hasLoggedIn && agg.userKey) {
      uniqueLoggedInUsers.add(agg.userKey);
    }
    if (agg.hasHomeReady && agg.userKey) {
      uniqueLoggedInHomeUsers.add(agg.userKey);
      homeActors.add(actorKey);

      const firstHome = firstHomeByUser.get(agg.userKey);
      const isReturning =
        (firstHome !== undefined && firstHome < windowStartMs) || agg.returningFlag;
      homeReturningMap.set(
        agg.userKey,
        Boolean(homeReturningMap.get(agg.userKey) || isReturning)
      );
    }
  }

  let usersDidNotReachHome = 0;
  for (const actorKey of uniqueLaunchActors) {
    if (!homeActors.has(actorKey)) {
      usersDidNotReachHome += 1;
    }
  }

  let returningUsers = 0;
  let firstTimeUsers = 0;
  for (const isReturning of homeReturningMap.values()) {
    if (isReturning) {
      returningUsers += 1;
    } else {
      firstTimeUsers += 1;
    }
  }

  return {
    windowDays,
    generatedAt: new Date(nowMs).toISOString(),
    totalUniqueLaunchUsers: uniqueLaunchActors.size,
    totalAppLaunches,
    uniqueLoggedInUsers: uniqueLoggedInUsers.size,
    uniqueLoggedInUsersReachedHome: uniqueLoggedInHomeUsers.size,
    usersDidNotReachHome,
    launchesDidNotReachHome,
    failedSessionRestorations,
    totalAuthFailures,
    avgLaunchToHomeMs: average(launchToHomeDurations),
    avgSplashDurationMs: average(splashDurations),
    avgAuthDurationMs: average(authDurations),
    avgHomeLoadDurationMs: average(homeLoadDurations),
    dau: dauUsers.size,
    wau: wauUsers.size,
    mau: mauUsers.size,
    returningUsers,
    firstTimeUsers,
  };
}

export function formatDurationMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}
