-- ============================================================================
-- BinRo PG — Stage 14G: Fix Subscription Date Order in admin_update_subscription_status
-- ============================================================================
-- Applies after: 20261209140000_stage_14e_fix_internal_admin_nullif.sql
--
-- Forward-only repair:
--   1. Preserve exact behavior, signature, return contract, admin checks,
--      locking, allowed statuses, audit logging, ownership (`postgres`),
--      `SECURITY DEFINER`, empty `search_path`, and `service_role`-only ACL of
--      `public.admin_update_subscription_status(uuid, uuid, text, date, text)`.
--   2. When a caller supplies an earlier `p_end_date` (for example,
--      `CURRENT_DATE - 1` on a same-day-activated or pending subscription)
--      such that `v_start_date > v_end_date`, clamp `v_start_date` using
--      unqualified `LEAST(v_start_date, v_end_date)` so `subscriptions_date_order_chk`
--      (`end_date >= start_date`) remains satisfied while preserving existing
--      `start_date` whenever the date order is already valid.
--   3. Include `start_date` in both old and new snapshots recorded in
--      `app_private.append_platform_audit_log(...)` so any date adjustment is
--      explicitly auditable.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_update_subscription_status(
  p_admin_id uuid,
  p_subscription_id uuid,
  p_new_status text,
  p_end_date date DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_start_date date;
  v_end_date date;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_new_status NOT IN ('pending', 'trial', 'active', 'expired', 'suspended', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid target subscription status: %', p_new_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.*
  INTO v_sub
  FROM public.subscriptions AS s
  WHERE s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_start_date := COALESCE(v_sub.start_date, CASE WHEN p_new_status IN ('active', 'expired') THEN CURRENT_DATE ELSE NULL END);
  v_end_date := COALESCE(p_end_date, v_sub.end_date);

  IF p_new_status = 'active' AND v_end_date IS NULL THEN
    SELECT v_start_date + sp.billing_duration_days
    INTO v_end_date
    FROM public.subscription_plans AS sp
    WHERE sp.id = v_sub.plan_id;
  END IF;

  IF v_start_date IS NOT NULL
     AND v_end_date IS NOT NULL
     AND v_start_date > v_end_date THEN
    v_start_date := LEAST(v_start_date, v_end_date);
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'on', true);

    UPDATE public.subscriptions
    SET status = p_new_status,
        start_date = v_start_date,
        end_date = v_end_date,
        updated_by_admin_id = v_admin.id
    WHERE id = v_sub.id;

    PERFORM app_private.append_platform_audit_log(
      'subscription',
      v_sub.id,
      v_sub.business_id,
      NULL,
      'subscription_status_changed',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object(
        'status', v_sub.status,
        'start_date', v_sub.start_date,
        'end_date', v_sub.end_date
      ),
      pg_catalog.jsonb_build_object(
        'status', p_new_status,
        'start_date', v_start_date,
        'end_date', v_end_date
      ),
      p_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'subscription_id', v_sub.id,
    'business_id', v_sub.business_id,
    'previous_status', v_sub.status,
    'new_status', p_new_status,
    'end_date', v_end_date
  );
END;
$$;

ALTER FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) TO service_role;

-- ----------------------------------------------------------------------------
-- Self-Verification Checks (Metadata, ACLs, Source Repair & Constraint Check)
-- ----------------------------------------------------------------------------

DO $stage_14g_verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'admin_update_subscription_status'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND p.prosrc !~* 'pg_catalog\.least'
  ) THEN
    RAISE EXCEPTION 'Stage 14G verification failed: admin_update_subscription_status metadata or source repair invalid';
  END IF;

  IF pg_catalog.has_function_privilege('anon', 'public.admin_update_subscription_status(uuid,uuid,text,date,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_update_subscription_status(uuid,uuid,text,date,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_update_subscription_status(uuid,uuid,text,date,text)', 'EXECUTE')
     OR EXISTS (
       SELECT 1
       FROM pg_catalog.pg_proc AS p
       JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = 'admin_update_subscription_status'
         AND (
           p.proacl IS NULL
           OR EXISTS (
             SELECT 1
             FROM pg_catalog.aclexplode(p.proacl) AS a
             WHERE a.grantee = 0::oid
               AND a.privilege_type = 'EXECUTE'
           )
         )
     ) THEN
    RAISE EXCEPTION 'Stage 14G verification failed: admin_update_subscription_status ACL must grant EXECUTE exclusively to service_role';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS c
    WHERE c.conrelid = 'public.subscriptions'::regclass
      AND c.conname = 'subscriptions_date_order_chk'
      AND c.contype = 'c'
      AND c.convalidated = true
  ) THEN
    RAISE EXCEPTION 'Stage 14G verification failed: subscriptions_date_order_chk constraint missing or unvalidated';
  END IF;
END
$stage_14g_verify$;
