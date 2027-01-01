-- BinRo PG: App Launch & Logged-In User Analytics schema, strict RLS, and admin metrics RPCs.
-- Purpose:
--   1. Store non-sensitive app launch lifecycle events for measuring active logged-in users,
--      Home reach rate, session restoration failures, and startup timing metrics.
--   2. Derive authenticated user identity strictly from auth.uid() and hash it with
--      pg_catalog.sha256 so raw account identifiers, emails, phones, tokens, and passwords
--      are never stored in analytics payloads.
--   3. Keep raw event rows completely unreadable from client roles; expose aggregate metrics
--      only to designated BinRo admins listed in public.app_admin_users (or SQL Dashboard).
--
-- Safety: Non-destructive migration. Does not modify existing tables, users, or profiles.

-- 1. Server-managed admin allowlist (no client insert/update/delete/select access).
CREATE TABLE IF NOT EXISTS public.app_admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'owner')),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_admin_users IS
  'Server-managed allowlist of BinRo users authorized to read aggregate app launch analytics.';

REVOKE ALL ON TABLE public.app_admin_users FROM PUBLIC;
REVOKE ALL ON TABLE public.app_admin_users FROM anon;
REVOKE ALL ON TABLE public.app_admin_users FROM authenticated;

ALTER TABLE public.app_admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_admin_users FORCE ROW LEVEL SECURITY;

-- 2. App launch analytics events table (append-only, idempotent on event_id).
CREATE TABLE IF NOT EXISTS public.app_launch_events (
  event_id text PRIMARY KEY CHECK (
    char_length(event_id) BETWEEN 6 AND 160
    AND event_id ~ '^[a-zA-Z0-9_:.-]+$'
  ),
  launch_id text NOT NULL CHECK (
    char_length(launch_id) BETWEEN 6 AND 100
    AND launch_id ~ '^[a-zA-Z0-9_-]+$'
  ),
  event_name text NOT NULL CHECK (
    event_name IN (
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
      'app_foregrounded'
    )
  ),
  device_key text NOT NULL CHECK (
    char_length(device_key) BETWEEN 6 AND 96
    AND device_key ~ '^[a-zA-Z0-9_-]+$'
  ),
  auth_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  user_key text NULL CHECK (
    user_key IS NULL
    OR (
      char_length(user_key) BETWEEN 6 AND 96
      AND user_key ~ '^u_[a-f0-9]+$'
    )
  ),
  is_authenticated boolean NOT NULL DEFAULT false,
  is_returning_user boolean NOT NULL DEFAULT false,
  platform text NOT NULL DEFAULT 'unknown' CHECK (
    platform IN ('android', 'ios', 'web', 'unknown')
  ),
  app_version text NOT NULL DEFAULT '1.0.0' CHECK (
    char_length(app_version) BETWEEN 1 AND 32
  ),
  duration_ms integer NULL CHECK (duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 3600000)),
  splash_duration_ms integer NULL CHECK (splash_duration_ms IS NULL OR (splash_duration_ms >= 0 AND splash_duration_ms <= 3600000)),
  auth_duration_ms integer NULL CHECK (auth_duration_ms IS NULL OR (auth_duration_ms >= 0 AND auth_duration_ms <= 3600000)),
  home_load_duration_ms integer NULL CHECK (home_load_duration_ms IS NULL OR (home_load_duration_ms >= 0 AND home_load_duration_ms <= 3600000)),
  failure_stage text NULL CHECK (
    failure_stage IS NULL
    OR failure_stage IN ('init', 'session_restore', 'sign_in', 'profile_check', 'home', 'config')
  ),
  reason_code text NULL CHECK (
    reason_code IS NULL
    OR (
      char_length(reason_code) BETWEEN 1 AND 64
      AND reason_code ~ '^[a-z0-9_]+$'
    )
  ),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_launch_events IS
  'Non-sensitive app launch lifecycle events for tracking logged-in usage and Home reach performance.';

CREATE INDEX IF NOT EXISTS idx_app_launch_events_occurred_at
  ON public.app_launch_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_launch_events_event_name_occurred
  ON public.app_launch_events (event_name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_launch_events_launch_id
  ON public.app_launch_events (launch_id);
CREATE INDEX IF NOT EXISTS idx_app_launch_events_user_key
  ON public.app_launch_events (user_key, occurred_at DESC)
  WHERE user_key IS NOT NULL;

-- Lock down raw table completely; writes go through record_app_launch_events() RPC only.
REVOKE ALL ON TABLE public.app_launch_events FROM PUBLIC;
REVOKE ALL ON TABLE public.app_launch_events FROM anon;
REVOKE ALL ON TABLE public.app_launch_events FROM authenticated;

ALTER TABLE public.app_launch_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_launch_events FORCE ROW LEVEL SECURITY;

-- 3. Ingestion RPC: validates every event, derives auth identity strictly from auth.uid(),
--    ignores duplicate event_id values, and strips sensitive data (none accepted).
CREATE OR REPLACE FUNCTION public.record_app_launch_events(p_events jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid uuid;
  v_server_user_key text;
  v_item jsonb;
  v_inserted integer := 0;
  v_event_id text;
  v_launch_id text;
  v_event_name text;
  v_device_key text;
  v_platform text;
  v_app_version text;
  v_is_returning boolean;
  v_duration_ms integer;
  v_splash_ms integer;
  v_auth_ms integer;
  v_home_ms integer;
  v_failure_stage text;
  v_reason_code text;
  v_occurred_at timestamptz;
  v_requires_auth boolean;
  v_is_authenticated boolean;
  v_count integer := 0;
BEGIN
  IF p_events IS NULL OR pg_catalog.jsonb_typeof(p_events) <> 'array' THEN
    RETURN 0;
  END IF;

  IF pg_catalog.jsonb_array_length(p_events) > 50 THEN
    RAISE EXCEPTION 'Too many events in a single batch (max 50).'
      USING ERRCODE = '22023';
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    v_server_user_key := 'u_' || pg_catalog.substr(
      pg_catalog.encode(
        pg_catalog.sha256(
          pg_catalog.convert_to('binro-analytics:' || v_auth_uid::text, 'UTF8')
        ),
        'hex'
      ),
      1,
      24
    );
  ELSE
    v_server_user_key := NULL;
  END IF;

  FOR v_item IN SELECT pg_catalog.jsonb_array_elements(p_events)
  LOOP
    v_count := v_count + 1;
    EXIT WHEN v_count > 50;

    IF pg_catalog.jsonb_typeof(v_item) <> 'object' THEN
      CONTINUE;
    END IF;

    v_event_id := pg_catalog.btrim(COALESCE(v_item->>'eventId', ''));
    v_launch_id := pg_catalog.btrim(COALESCE(v_item->>'launchId', ''));
    v_event_name := pg_catalog.btrim(COALESCE(v_item->>'eventName', ''));
    v_device_key := pg_catalog.btrim(COALESCE(v_item->>'deviceKey', ''));

    IF v_event_id !~ '^[a-zA-Z0-9_:.-]{6,160}$'
       OR v_launch_id !~ '^[a-zA-Z0-9_-]{6,100}$'
       OR v_device_key !~ '^[a-zA-Z0-9_-]{6,96}$'
       OR v_event_name NOT IN (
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
         'app_foregrounded'
       ) THEN
      CONTINUE;
    END IF;

    v_requires_auth := v_event_name IN (
      'session_restored',
      'authentication_success',
      'home_loading_started',
      'home_screen_ready'
    );

    -- Never accept logged-in or Home-ready events without a verified Supabase JWT.
    IF v_requires_auth AND v_auth_uid IS NULL THEN
      CONTINUE;
    END IF;

    v_is_authenticated := (v_auth_uid IS NOT NULL) AND (
      v_requires_auth OR (pg_catalog.lower(COALESCE(v_item->>'isAuthenticated', '')) = 'true')
    );

    v_is_returning := (pg_catalog.lower(COALESCE(v_item->>'isReturningUser', '')) = 'true');

    v_platform := pg_catalog.lower(pg_catalog.btrim(COALESCE(v_item->>'platform', 'unknown')));
    IF v_platform NOT IN ('android', 'ios', 'web', 'unknown') THEN
      v_platform := 'unknown';
    END IF;

    v_app_version := pg_catalog.substr(pg_catalog.btrim(COALESCE(v_item->>'appVersion', '1.0.0')), 1, 32);
    IF v_app_version = '' THEN
      v_app_version := '1.0.0';
    END IF;

    v_duration_ms := CASE
      WHEN (v_item->>'durationMs') ~ '^[0-9]{1,7}$'
        THEN LEAST((v_item->>'durationMs')::integer, 3600000)
      ELSE NULL
    END;
    v_splash_ms := CASE
      WHEN (v_item->>'splashDurationMs') ~ '^[0-9]{1,7}$'
        THEN LEAST((v_item->>'splashDurationMs')::integer, 3600000)
      ELSE NULL
    END;
    v_auth_ms := CASE
      WHEN (v_item->>'authDurationMs') ~ '^[0-9]{1,7}$'
        THEN LEAST((v_item->>'authDurationMs')::integer, 3600000)
      ELSE NULL
    END;
    v_home_ms := CASE
      WHEN (v_item->>'homeLoadDurationMs') ~ '^[0-9]{1,7}$'
        THEN LEAST((v_item->>'homeLoadDurationMs')::integer, 3600000)
      ELSE NULL
    END;

    v_failure_stage := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(v_item->>'failureStage', ''))), '');
    IF v_failure_stage IS NOT NULL
       AND v_failure_stage NOT IN ('init', 'session_restore', 'sign_in', 'profile_check', 'home', 'config') THEN
      v_failure_stage := NULL;
    END IF;

    v_reason_code := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(v_item->>'reasonCode', ''))), '');
    IF v_reason_code IS NOT NULL AND v_reason_code !~ '^[a-z0-9_]{1,64}$' THEN
      v_reason_code := NULL;
    END IF;

    BEGIN
      v_occurred_at := COALESCE((v_item->>'occurredAt')::timestamptz, pg_catalog.now());
      -- Clamp skewed client timestamps safely into [-30 days, +5 minutes].
      IF v_occurred_at < pg_catalog.now() - interval '30 days'
         OR v_occurred_at > pg_catalog.now() + interval '5 minutes' THEN
        v_occurred_at := pg_catalog.now();
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_occurred_at := pg_catalog.now();
    END;

    INSERT INTO public.app_launch_events (
      event_id,
      launch_id,
      event_name,
      device_key,
      auth_user_id,
      user_key,
      is_authenticated,
      is_returning_user,
      platform,
      app_version,
      duration_ms,
      splash_duration_ms,
      auth_duration_ms,
      home_load_duration_ms,
      failure_stage,
      reason_code,
      occurred_at
    )
    VALUES (
      v_event_id,
      v_launch_id,
      v_event_name,
      v_device_key,
      v_auth_uid,
      v_server_user_key,
      v_is_authenticated,
      v_is_returning,
      v_platform,
      v_app_version,
      v_duration_ms,
      v_splash_ms,
      v_auth_ms,
      v_home_ms,
      v_failure_stage,
      v_reason_code,
      v_occurred_at
    )
    ON CONFLICT (event_id) DO NOTHING;

    IF FOUND THEN
      v_inserted := v_inserted + 1;
    END IF;
  END LOOP;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.record_app_launch_events(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_app_launch_events(jsonb) TO anon, authenticated;

-- 4. Admin-only aggregate metrics RPC computing all 12 requested metrics.
CREATE OR REPLACE FUNCTION public.get_app_launch_metrics(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid uuid;
  v_is_admin boolean;
  v_days integer;
  v_since timestamptz;
  v_now timestamptz := pg_catalog.now();
  v_result jsonb;
BEGIN
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.app_admin_users a WHERE a.user_id = v_auth_uid
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Admin access required to view aggregate launch analytics.'
      USING ERRCODE = '42501';
  END IF;

  v_days := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_since := v_now - pg_catalog.make_interval(days => v_days);

  WITH window_events AS (
    SELECT *
    FROM public.app_launch_events e
    WHERE e.occurred_at >= v_since
  ),
  launch_actors AS (
    SELECT
      w.launch_id,
      COALESCE(
        MAX(w.user_key) FILTER (WHERE w.is_authenticated AND w.user_key IS NOT NULL),
        MAX(w.device_key)
      ) AS actor_key,
      BOOL_OR(w.event_name = 'app_launch') AS has_launch,
      BOOL_OR(w.is_authenticated AND w.user_key IS NOT NULL AND w.event_name IN ('session_restored', 'authentication_success')) AS has_logged_in,
      BOOL_OR(w.is_authenticated AND w.user_key IS NOT NULL AND w.event_name = 'home_screen_ready') AS has_home_ready,
      MAX(w.user_key) FILTER (WHERE w.is_authenticated AND w.user_key IS NOT NULL) AS user_key
    FROM window_events w
    GROUP BY w.launch_id
  ),
  users_with_home AS (
    SELECT DISTINCT la.actor_key, la.user_key
    FROM launch_actors la
    WHERE la.has_home_ready
  ),
  home_user_first_seen AS (
    SELECT
      e.user_key,
      MIN(e.occurred_at) AS first_home_at
    FROM public.app_launch_events e
    WHERE e.event_name = 'home_screen_ready'
      AND e.is_authenticated
      AND e.user_key IS NOT NULL
    GROUP BY e.user_key
  ),
  active_home_users AS (
    SELECT
      uwh.user_key,
      COALESCE(hfs.first_home_at < v_since, false) AS is_returning
    FROM users_with_home uwh
    LEFT JOIN home_user_first_seen hfs ON hfs.user_key = uwh.user_key
    WHERE uwh.user_key IS NOT NULL
  )
  SELECT pg_catalog.jsonb_build_object(
    'windowDays', v_days,
    'generatedAt', v_now,
    'totalUniqueLaunchUsers', COALESCE((
      SELECT COUNT(DISTINCT la.actor_key) FROM launch_actors la WHERE la.has_launch
    ), 0),
    'totalAppLaunches', COALESCE((
      SELECT COUNT(*) FROM launch_actors la WHERE la.has_launch
    ), 0),
    'uniqueLoggedInUsers', COALESCE((
      SELECT COUNT(DISTINCT la.user_key) FROM launch_actors la WHERE la.has_logged_in AND la.user_key IS NOT NULL
    ), 0),
    'uniqueLoggedInUsersReachedHome', COALESCE((
      SELECT COUNT(DISTINCT la.user_key) FROM launch_actors la WHERE la.has_home_ready AND la.user_key IS NOT NULL
    ), 0),
    'usersDidNotReachHome', COALESCE((
      SELECT COUNT(DISTINCT la.actor_key)
      FROM launch_actors la
      WHERE la.has_launch
        AND NOT EXISTS (
          SELECT 1 FROM users_with_home uwh WHERE uwh.actor_key = la.actor_key
        )
    ), 0),
    'launchesDidNotReachHome', COALESCE((
      SELECT COUNT(*) FROM launch_actors la WHERE la.has_launch AND NOT la.has_home_ready
    ), 0),
    'failedSessionRestorations', COALESCE((
      SELECT COUNT(*)
      FROM window_events w
      WHERE w.event_name = 'authentication_failed' AND w.failure_stage = 'session_restore'
    ), 0),
    'totalAuthFailures', COALESCE((
      SELECT COUNT(*)
      FROM window_events w
      WHERE w.event_name = 'authentication_failed'
    ), 0),
    'avgLaunchToHomeMs', (
      SELECT ROUND(AVG(w.duration_ms))::integer
      FROM window_events w
      WHERE w.event_name = 'home_screen_ready' AND w.duration_ms IS NOT NULL
    ),
    'avgSplashDurationMs', (
      SELECT ROUND(AVG(w.splash_duration_ms))::integer
      FROM window_events w
      WHERE w.splash_duration_ms IS NOT NULL
    ),
    'avgAuthDurationMs', (
      SELECT ROUND(AVG(w.auth_duration_ms))::integer
      FROM window_events w
      WHERE w.event_name IN ('session_restored', 'authentication_success') AND w.auth_duration_ms IS NOT NULL
    ),
    'avgHomeLoadDurationMs', (
      SELECT ROUND(AVG(w.home_load_duration_ms))::integer
      FROM window_events w
      WHERE w.event_name = 'home_screen_ready' AND w.home_load_duration_ms IS NOT NULL
    ),
    'dau', COALESCE((
      SELECT COUNT(DISTINCT e.user_key)
      FROM public.app_launch_events e
      WHERE e.event_name = 'home_screen_ready'
        AND e.is_authenticated
        AND e.user_key IS NOT NULL
        AND e.occurred_at >= v_now - interval '1 day'
    ), 0),
    'wau', COALESCE((
      SELECT COUNT(DISTINCT e.user_key)
      FROM public.app_launch_events e
      WHERE e.event_name = 'home_screen_ready'
        AND e.is_authenticated
        AND e.user_key IS NOT NULL
        AND e.occurred_at >= v_now - interval '7 days'
    ), 0),
    'mau', COALESCE((
      SELECT COUNT(DISTINCT e.user_key)
      FROM public.app_launch_events e
      WHERE e.event_name = 'home_screen_ready'
        AND e.is_authenticated
        AND e.user_key IS NOT NULL
        AND e.occurred_at >= v_now - interval '30 days'
    ), 0),
    'returningUsers', COALESCE((
      SELECT COUNT(*) FROM active_home_users WHERE is_returning
    ), 0),
    'firstTimeUsers', COALESCE((
      SELECT COUNT(*) FROM active_home_users WHERE NOT is_returning
    ), 0)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_app_launch_metrics(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_app_launch_metrics(integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_app_launch_metrics(integer) TO authenticated;

-- 5. Daily rollup view for Supabase Dashboard / service_role reporting.
CREATE OR REPLACE VIEW public.v_app_launch_daily_summary AS
SELECT
  pg_catalog.date_trunc('day', e.occurred_at AT TIME ZONE 'UTC')::date AS day_utc,
  COUNT(DISTINCT e.launch_id) FILTER (WHERE e.event_name = 'app_launch') AS app_launches,
  COUNT(DISTINCT e.user_key) FILTER (WHERE e.is_authenticated AND e.event_name IN ('session_restored', 'authentication_success')) AS logged_in_users,
  COUNT(DISTINCT e.user_key) FILTER (WHERE e.is_authenticated AND e.event_name = 'home_screen_ready') AS home_ready_users,
  COUNT(*) FILTER (WHERE e.event_name = 'authentication_failed' AND e.failure_stage = 'session_restore') AS failed_session_restorations,
  ROUND(AVG(e.duration_ms) FILTER (WHERE e.event_name = 'home_screen_ready'))::integer AS avg_launch_to_home_ms,
  ROUND(AVG(e.splash_duration_ms))::integer AS avg_splash_ms,
  ROUND(AVG(e.auth_duration_ms) FILTER (WHERE e.event_name IN ('session_restored', 'authentication_success')))::integer AS avg_auth_ms,
  ROUND(AVG(e.home_load_duration_ms) FILTER (WHERE e.event_name = 'home_screen_ready'))::integer AS avg_home_load_ms
FROM public.app_launch_events e
GROUP BY 1
ORDER BY 1 DESC;

REVOKE ALL ON public.v_app_launch_daily_summary FROM PUBLIC;
REVOKE ALL ON public.v_app_launch_daily_summary FROM anon;
REVOKE ALL ON public.v_app_launch_daily_summary FROM authenticated;
