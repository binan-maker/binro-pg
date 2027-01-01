import Constants from 'expo-constants';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import {
  MAX_FLUSH_BATCH_SIZE,
  LAUNCH_ANALYTICS_STORAGE_FILE,
  appendAnalyticsEvent,
  clampDurationMs,
  computeAppLaunchMetrics,
  createEmptyAnalyticsStore,
  generateOpaqueId,
  hashUserKeyFallback,
  normalizeAppVersion,
  normalizePlatform,
  sanitizeAnalyticsStore,
  sanitizeReasonCode,
  type AnalyticsFailureStage,
  type AppLaunchEventName,
  type AppLaunchEventRecord,
  type AppLaunchMetricsSummary,
  type PersistedAnalyticsStore,
} from '@/lib/launch-analytics-core';
import { readOwnerJsonFile, writeOwnerJsonFile } from '@/lib/profile-settings-storage';
import { supabase } from '@/lib/supabase';

const AUTH_REQUIRED_EVENTS = new Set<AppLaunchEventName>([
  'session_restored',
  'authentication_success',
  'home_loading_started',
  'home_screen_ready',
]);

type ExpoCryptoModule = {
  CryptoDigestAlgorithm?: { SHA256?: string };
  digestStringAsync?: (algorithm: string, data: string) => Promise<string>;
};

let cachedCrypto: ExpoCryptoModule | null | undefined;
function getOptionalExpoCrypto(): ExpoCryptoModule | null {
  if (cachedCrypto !== undefined) return cachedCrypto;
  try {
    // Optional lazy load keeps Node unit tests clean while preferring SHA-256 on device.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedCrypto = require('expo-crypto') as ExpoCryptoModule;
    return cachedCrypto;
  } catch {
    cachedCrypto = null;
    return null;
  }
}

type LaunchSessionState = {
  launchId: string;
  processStartedAt: number;
  splashShownAt: number | null;
  splashDurationMs: number | null;
  initStartedAt: number | null;
  sessionCheckStartedAt: number | null;
  authDurationMs: number | null;
  homeLoadingStartedAt: number | null;
  homeLoadDurationMs: number | null;
  userKey: string | null;
  isAuthenticated: boolean;
  emittedOnce: Set<string>;
  returningByUserKey: Map<string, boolean>;
};

let storeCache: PersistedAnalyticsStore | null = null;
let sessionState: LaunchSessionState | null = null;
let flushInFlight = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let appStateSubscription: { remove: () => void } | null = null;
let lastAppState: AppStateStatus = AppState.currentState;
let eventSequence = 0;

const cachedUserKeyMap = new Map<string, string>();

function getAppVersion(): string {
  try {
    return normalizeAppVersion(Constants.expoConfig?.version ?? '1.0.0');
  } catch {
    return '1.0.0';
  }
}

function getCurrentPlatform() {
  return normalizePlatform(Platform.OS);
}

function getStore(): PersistedAnalyticsStore {
  if (storeCache) return storeCache;
  const parsed = readOwnerJsonFile(LAUNCH_ANALYTICS_STORAGE_FILE);
  const sanitized = sanitizeAnalyticsStore(parsed);
  if (sanitized) {
    storeCache = sanitized;
    return storeCache;
  }
  const fresh = createEmptyAnalyticsStore(generateOpaqueId('d'));
  storeCache = fresh;
  schedulePersist();
  return storeCache;
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (storeCache) {
      writeOwnerJsonFile(LAUNCH_ANALYTICS_STORAGE_FILE, storeCache);
    }
  }, 50);
}

function persistNow(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (storeCache) {
    writeOwnerJsonFile(LAUNCH_ANALYTICS_STORAGE_FILE, storeCache);
  }
}

function resolveUserKeySync(rawUserId: string | null | undefined): string | null {
  const trimmed = rawUserId?.trim();
  if (!trimmed) return null;
  const cached = cachedUserKeyMap.get(trimmed);
  if (cached) return cached;

  const fallback = hashUserKeyFallback(trimmed);
  cachedUserKeyMap.set(trimmed, fallback);

  // Warm SHA-256 asynchronously for future launches without blocking startup.
  const cryptoMod = getOptionalExpoCrypto();
  const algo = cryptoMod?.CryptoDigestAlgorithm?.SHA256;
  if (cryptoMod?.digestStringAsync && algo) {
    void cryptoMod
      .digestStringAsync(algo, `binro-analytics:${trimmed}`)
      .then((digest) => {
        if (typeof digest === 'string' && /^[a-f0-9]{24,}$/i.test(digest)) {
          cachedUserKeyMap.set(trimmed, `u_${digest.slice(0, 24).toLowerCase()}`);
        }
      })
      .catch(() => {
        // Ignore hashing errors; server recomputes authoritative SHA-256 from auth.uid().
      });
  }

  return fallback;
}

function ensureLaunchSession(): LaunchSessionState {
  if (sessionState) return sessionState;
  const now = Date.now();
  sessionState = {
    launchId: generateOpaqueId('lnch'),
    processStartedAt: now,
    splashShownAt: null,
    splashDurationMs: null,
    initStartedAt: null,
    sessionCheckStartedAt: null,
    authDurationMs: null,
    homeLoadingStartedAt: null,
    homeLoadDurationMs: null,
    userKey: null,
    isAuthenticated: false,
    emittedOnce: new Set<string>(),
    returningByUserKey: new Map<string, boolean>(),
  };
  return sessionState;
}

function getIsReturningForLaunch(session: LaunchSessionState, userKey: string | null): boolean {
  if (!userKey) return false;
  const existing = session.returningByUserKey.get(userKey);
  if (existing !== undefined) return existing;

  const store = getStore();
  const seenBefore = store.knownUserKeys.includes(userKey);
  session.returningByUserKey.set(userKey, seenBefore);
  return seenBefore;
}

function enqueueEvent(params: {
  eventName: AppLaunchEventName;
  onceKey?: string;
  userKey?: string | null;
  isAuthenticated?: boolean;
  durationMs?: number | null;
  splashDurationMs?: number | null;
  authDurationMs?: number | null;
  homeLoadDurationMs?: number | null;
  failureStage?: AnalyticsFailureStage | null;
  reasonCode?: string | null;
  flushSoon?: boolean;
}): boolean {
  try {
    const session = ensureLaunchSession();
    if (params.onceKey) {
      if (session.emittedOnce.has(params.onceKey)) {
        return false;
      }
      session.emittedOnce.add(params.onceKey);
    }

    const effectiveUserKey = params.userKey !== undefined ? params.userKey : session.userKey;
    const isAuthenticated = Boolean(
      params.isAuthenticated !== undefined ? params.isAuthenticated : session.isAuthenticated
    );

    // Never record logged-in / Home events when no authenticated user exists.
    if (AUTH_REQUIRED_EVENTS.has(params.eventName) && (!isAuthenticated || !effectiveUserKey)) {
      return false;
    }

    const isReturningUser = getIsReturningForLaunch(session, effectiveUserKey);
    const store = getStore();
    eventSequence += 1;

    const record: AppLaunchEventRecord = {
      eventId: `${session.launchId}:${params.eventName}:${eventSequence}`,
      launchId: session.launchId,
      eventName: params.eventName,
      deviceKey: store.deviceKey,
      userKey: isAuthenticated ? effectiveUserKey : null,
      isAuthenticated,
      isReturningUser,
      platform: getCurrentPlatform(),
      appVersion: getAppVersion(),
      durationMs: clampDurationMs(params.durationMs),
      splashDurationMs: clampDurationMs(params.splashDurationMs),
      authDurationMs: clampDurationMs(params.authDurationMs),
      homeLoadDurationMs: clampDurationMs(params.homeLoadDurationMs),
      failureStage: params.failureStage ?? null,
      reasonCode: sanitizeReasonCode(params.reasonCode),
      occurredAt: new Date().toISOString(),
    };

    const { store: nextStore, added } = appendAnalyticsEvent(store, record);
    if (!added) return false;

    storeCache = nextStore;
    schedulePersist();

    if (params.flushSoon) {
      scheduleFlush(120);
    } else {
      scheduleFlush(1500);
    }
    return true;
  } catch {
    // Analytics must never throw or interrupt startup/navigation.
    return false;
  }
}

function scheduleFlush(delayMs = 1500): void {
  if (!supabase || flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushLaunchAnalyticsQueue();
  }, delayMs);
}

/**
 * Asynchronously flushes queued events to Supabase via `record_app_launch_events`.
 * Completely non-blocking; retains unsent events safely for retry on failure/offline.
 */
export async function flushLaunchAnalyticsQueue(): Promise<void> {
  if (flushInFlight || !supabase) return;
  const store = getStore();
  if (store.pendingQueue.length === 0) return;

  flushInFlight = true;
  try {
    const client = supabase;
    const { data: sessionData } = await client.auth.getSession();
    const hasJwt = Boolean(sessionData.session?.access_token);

    // Hold auth-required events locally until a Supabase JWT is present so server accepts them cleanly.
    const eligible = store.pendingQueue.filter(
      (event) => hasJwt || !AUTH_REQUIRED_EVENTS.has(event.eventName)
    );
    if (eligible.length === 0) return;

    const batch = eligible.slice(0, MAX_FLUSH_BATCH_SIZE);
    const { error } = await client.rpc('record_app_launch_events', {
      p_events: batch.map((e) => ({
        eventId: e.eventId,
        launchId: e.launchId,
        eventName: e.eventName,
        deviceKey: e.deviceKey,
        isAuthenticated: e.isAuthenticated,
        isReturningUser: e.isReturningUser,
        platform: e.platform,
        appVersion: e.appVersion,
        durationMs: e.durationMs,
        splashDurationMs: e.splashDurationMs,
        authDurationMs: e.authDurationMs,
        homeLoadDurationMs: e.homeLoadDurationMs,
        failureStage: e.failureStage,
        reasonCode: e.reasonCode,
        occurredAt: e.occurredAt,
      })),
    });

    if (error) {
      return;
    }

    const sentIds = new Set(batch.map((e) => e.eventId));
    const current = getStore();
    storeCache = {
      ...current,
      pendingQueue: current.pendingQueue.filter((e) => !sentIds.has(e.eventId)),
    };
    persistNow();

    if (storeCache.pendingQueue.some((e) => hasJwt || !AUTH_REQUIRED_EVENTS.has(e.eventName))) {
      scheduleFlush(300);
    }
  } catch {
    // Silent retry later (next foreground / auth / launch).
  } finally {
    flushInFlight = false;
  }
}

function handleAppStateChange(nextState: AppStateStatus): void {
  const prevState = lastAppState;
  lastAppState = nextState;

  if (prevState === nextState) return;

  if (nextState === 'background' && prevState !== 'background') {
    enqueueEvent({
      eventName: 'app_backgrounded',
      flushSoon: true,
    });
    persistNow();
    return;
  }

  if (nextState === 'active' && prevState === 'background') {
    enqueueEvent({
      eventName: 'app_foregrounded',
      flushSoon: true,
    });
  }
}

/**
 * Starts tracking the current cold app launch and attaches a single AppState
 * listener for background/foreground transitions. Safe to call repeatedly.
 */
export function startAppLaunchTracking(): () => void {
  ensureLaunchSession();
  enqueueEvent({
    eventName: 'app_launch',
    onceKey: 'app_launch',
  });

  if (!appStateSubscription) {
    lastAppState = AppState.currentState;
    appStateSubscription = AppState.addEventListener('change', handleAppStateChange);
  }

  return () => {
    // Keep listener active for the root app lifetime; only clean up timer if needed.
    persistNow();
  };
}

export function trackSplashScreenShown(): void {
  const session = ensureLaunchSession();
  if (session.splashShownAt === null) {
    session.splashShownAt = Date.now();
  }
  enqueueEvent({
    eventName: 'splash_screen_shown',
    onceKey: 'splash_screen_shown',
  });
}

export function trackSplashScreenHidden(): void {
  const session = ensureLaunchSession();
  if (session.splashDurationMs !== null) return;
  const start = session.splashShownAt ?? session.processStartedAt;
  session.splashDurationMs = clampDurationMs(Date.now() - start);
}

export function trackAppInitializationStarted(): void {
  const session = ensureLaunchSession();
  if (session.initStartedAt === null) {
    session.initStartedAt = Date.now();
  }
  enqueueEvent({
    eventName: 'app_initialization_started',
    onceKey: 'app_initialization_started',
  });
}

export function trackSessionCheckStarted(): void {
  const session = ensureLaunchSession();
  if (session.sessionCheckStartedAt === null) {
    session.sessionCheckStartedAt = Date.now();
  }
  enqueueEvent({
    eventName: 'session_check_started',
    onceKey: 'session_check_started',
  });
}

export function trackSessionRestored(rawUserId: string): void {
  const session = ensureLaunchSession();
  const userKey = resolveUserKeySync(rawUserId);
  if (!userKey) return;

  const authDurationMs =
    session.sessionCheckStartedAt !== null
      ? clampDurationMs(Date.now() - session.sessionCheckStartedAt)
      : null;

  session.userKey = userKey;
  session.isAuthenticated = true;
  if (session.authDurationMs === null && authDurationMs !== null) {
    session.authDurationMs = authDurationMs;
  }

  enqueueEvent({
    eventName: 'session_restored',
    onceKey: `session_restored:${userKey}`,
    userKey,
    isAuthenticated: true,
    authDurationMs,
    flushSoon: false,
  });
}

export function trackAuthenticationSuccess(
  rawUserId: string,
  method: 'session_restore' | 'google_native' | 'google_web' = 'session_restore'
): void {
  const session = ensureLaunchSession();
  const userKey = resolveUserKeySync(rawUserId);
  if (!userKey) return;

  const authDurationMs =
    session.authDurationMs ??
    (session.sessionCheckStartedAt !== null
      ? clampDurationMs(Date.now() - session.sessionCheckStartedAt)
      : null);

  session.userKey = userKey;
  session.isAuthenticated = true;
  if (session.authDurationMs === null && authDurationMs !== null) {
    session.authDurationMs = authDurationMs;
  }

  enqueueEvent({
    eventName: 'authentication_success',
    onceKey: `authentication_success:${userKey}`,
    userKey,
    isAuthenticated: true,
    authDurationMs,
    reasonCode: method,
    flushSoon: true,
  });
}

export function trackAuthenticationFailed(
  failureStage: AnalyticsFailureStage,
  reasonCode: string
): void {
  const session = ensureLaunchSession();
  const authDurationMs =
    session.sessionCheckStartedAt !== null
      ? clampDurationMs(Date.now() - session.sessionCheckStartedAt)
      : null;

  enqueueEvent({
    eventName: 'authentication_failed',
    onceKey: failureStage === 'session_restore' ? 'authentication_failed:session_restore' : undefined,
    isAuthenticated: false,
    userKey: null,
    authDurationMs,
    failureStage,
    reasonCode,
    flushSoon: true,
  });
}

export function trackUserSignedOut(): void {
  const session = ensureLaunchSession();
  session.userKey = null;
  session.isAuthenticated = false;
  persistNow();
}

export function trackHomeLoadingStarted(rawUserId: string | null | undefined): void {
  const session = ensureLaunchSession();
  const userKey = resolveUserKeySync(rawUserId);
  if (!userKey) return;

  session.userKey = userKey;
  session.isAuthenticated = true;
  if (session.homeLoadingStartedAt === null) {
    session.homeLoadingStartedAt = Date.now();
  }

  enqueueEvent({
    eventName: 'home_loading_started',
    onceKey: `home_loading_started:${userKey}`,
    userKey,
    isAuthenticated: true,
  });
}

export function trackHomeScreenReady(rawUserId: string | null | undefined): void {
  const session = ensureLaunchSession();
  const userKey = resolveUserKeySync(rawUserId);
  if (!userKey) return;

  const now = Date.now();
  session.userKey = userKey;
  session.isAuthenticated = true;

  const totalLaunchToHomeMs = clampDurationMs(now - session.processStartedAt);
  const homeLoadDurationMs =
    session.homeLoadingStartedAt !== null
      ? clampDurationMs(now - session.homeLoadingStartedAt)
      : 0;
  session.homeLoadDurationMs = homeLoadDurationMs;

  enqueueEvent({
    eventName: 'home_screen_ready',
    onceKey: `home_screen_ready:${userKey}`,
    userKey,
    isAuthenticated: true,
    durationMs: totalLaunchToHomeMs,
    splashDurationMs: session.splashDurationMs,
    authDurationMs: session.authDurationMs,
    homeLoadDurationMs,
    flushSoon: true,
  });
}

export function trackAppLaunchFailed(
  failureStage: AnalyticsFailureStage,
  reasonCode: string,
  rawUserId?: string | null
): void {
  const session = ensureLaunchSession();
  const userKey = rawUserId ? resolveUserKeySync(rawUserId) : session.userKey;
  const isAuthenticated = Boolean(userKey && (rawUserId || session.isAuthenticated));

  enqueueEvent({
    eventName: 'app_launch_failed',
    onceKey: `app_launch_failed:${failureStage}:${reasonCode}`,
    userKey,
    isAuthenticated,
    durationMs: clampDurationMs(Date.now() - session.processStartedAt),
    splashDurationMs: session.splashDurationMs,
    authDurationMs: session.authDurationMs,
    failureStage,
    reasonCode,
    flushSoon: true,
  });
}

export function getLocalAppLaunchMetrics(windowDays = 30): AppLaunchMetricsSummary {
  const store = getStore();
  return computeAppLaunchMetrics(store.history, { windowDays });
}

export type FetchMetricsResult =
  | {
      ok: true;
      metrics: AppLaunchMetricsSummary;
      source: 'admin_supabase';
    }
  | {
      ok: false;
      reason: 'unconfigured' | 'unauthenticated' | 'not_admin' | 'error';
      message: string;
    };

function toNumberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function toNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function fetchAdminAppLaunchMetrics(windowDays = 30): Promise<FetchMetricsResult> {
  if (!supabase) {
    return {
      ok: false,
      reason: 'unconfigured',
      message: 'Supabase is not configured in this build. Showing this device only.',
    };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      return {
        ok: false,
        reason: 'unauthenticated',
        message: 'Sign in to view analytics.',
      };
    }

    const { data, error } = await supabase.rpc('get_app_launch_metrics', {
      p_days: windowDays,
    });

    if (error) {
      const code = (error as { code?: string }).code ?? '';
      const msg = (error.message ?? '').toLowerCase();
      if (code === '42501' || msg.includes('admin access required')) {
        return {
          ok: false,
          reason: 'not_admin',
          message: 'Global analytics are restricted to BinRo admins. Showing this device only.',
        };
      }
      if (code === 'PGRST202' || msg.includes('could not find the function')) {
        return {
          ok: false,
          reason: 'error',
          message:
            'Apply the app launch analytics Supabase migration to enable cross-user admin metrics.',
        };
      }
      return {
        ok: false,
        reason: 'error',
        message: 'Unable to fetch global launch analytics right now. Showing this device only.',
      };
    }

    if (!data || typeof data !== 'object') {
      return {
        ok: false,
        reason: 'error',
        message: 'Unexpected analytics response. Showing this device only.',
      };
    }

    const raw = data as Record<string, unknown>;
    return {
      ok: true,
      source: 'admin_supabase',
      metrics: {
        windowDays: toNumberOrZero(raw.windowDays) || windowDays,
        generatedAt:
          typeof raw.generatedAt === 'string' ? raw.generatedAt : new Date().toISOString(),
        totalUniqueLaunchUsers: toNumberOrZero(raw.totalUniqueLaunchUsers),
        totalAppLaunches: toNumberOrZero(raw.totalAppLaunches),
        uniqueLoggedInUsers: toNumberOrZero(raw.uniqueLoggedInUsers),
        uniqueLoggedInUsersReachedHome: toNumberOrZero(raw.uniqueLoggedInUsersReachedHome),
        usersDidNotReachHome: toNumberOrZero(raw.usersDidNotReachHome),
        launchesDidNotReachHome: toNumberOrZero(raw.launchesDidNotReachHome),
        failedSessionRestorations: toNumberOrZero(raw.failedSessionRestorations),
        totalAuthFailures: toNumberOrZero(raw.totalAuthFailures),
        avgLaunchToHomeMs: toNumberOrNull(raw.avgLaunchToHomeMs),
        avgSplashDurationMs: toNumberOrNull(raw.avgSplashDurationMs),
        avgAuthDurationMs: toNumberOrNull(raw.avgAuthDurationMs),
        avgHomeLoadDurationMs: toNumberOrNull(raw.avgHomeLoadDurationMs),
        dau: toNumberOrZero(raw.dau),
        wau: toNumberOrZero(raw.wau),
        mau: toNumberOrZero(raw.mau),
        returningUsers: toNumberOrZero(raw.returningUsers),
        firstTimeUsers: toNumberOrZero(raw.firstTimeUsers),
      },
    };
  } catch {
    return {
      ok: false,
      reason: 'error',
      message: 'Network unavailable while loading global metrics. Showing this device only.',
    };
  }
}

export function getPendingAnalyticsQueueCount(): number {
  return getStore().pendingQueue.length;
}
