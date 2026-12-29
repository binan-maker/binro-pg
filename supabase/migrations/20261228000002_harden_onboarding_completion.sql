-- BinRo PG: Harden onboarding completion protection on public.profiles.
-- Purpose:
--   1. Prevent authenticated/anonymous clients from directly inserting or updating
--      onboarding_completed, created_at, updated_at, or updating user_id.
--   2. Restrict authenticated table privileges to SELECT plus column-scoped
--      INSERT/UPDATE strictly on permitted profile fields (keeping RLS active).
--   3. Provide a tightly secured SECURITY DEFINER RPC (public.complete_user_onboarding)
--      that derives ownership exclusively from auth.uid(), validates all inputs,
--      handles concurrent first-time submissions atomically, preserves already
--      completed profiles, and sets onboarding_completed = true inside one transaction.
--
-- Safety: Non-destructive migration. Preserves public.profiles, existing rows,
--         CHECK constraints, and existing RLS policies (profiles_*_own).

-- 1. Replace table-level grants with strict column-level least-privilege grants.
REVOKE ALL ON TABLE public.profiles FROM PUBLIC;
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM authenticated;

GRANT SELECT ON TABLE public.profiles TO authenticated;

-- Authenticated clients may insert only their own profile identity and permitted fields.
-- onboarding_completed, created_at, and updated_at cannot be supplied by clients.
GRANT INSERT (
  user_id,
  first_name,
  middle_name,
  last_name,
  phone_number
) ON TABLE public.profiles TO authenticated;

-- Authenticated clients may update only permitted profile fields on their own row.
-- user_id, onboarding_completed, created_at, and updated_at cannot be directly updated.
GRANT UPDATE (
  first_name,
  middle_name,
  last_name,
  phone_number
) ON TABLE public.profiles TO authenticated;

-- 2. Defense-in-depth triggers enforcing server-controlled onboarding_completed and timestamps
--    even if table/column privileges are ever broadened accidentally.
CREATE OR REPLACE FUNCTION public.handle_profiles_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND NEW.onboarding_completed IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Onboarding completion must be finalized via complete_user_onboarding().'
      USING ERRCODE = '42501';
  END IF;

  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := pg_catalog.now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_before_insert ON public.profiles;
CREATE TRIGGER trg_profiles_before_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_profiles_before_insert();

CREATE OR REPLACE FUNCTION public.handle_profiles_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Cannot change profile ownership (user_id is immutable).'
      USING ERRCODE = '42501';
  END IF;

  IF current_user IN ('anon', 'authenticated')
     AND NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed THEN
    RAISE EXCEPTION 'Cannot directly modify onboarding_completed. Use complete_user_onboarding().'
      USING ERRCODE = '42501';
  END IF;

  NEW.created_at := OLD.created_at;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

-- Existing trigger trg_profiles_before_update automatically invokes the updated function.
-- Existing RLS policies (profiles_select_own, profiles_insert_own, profiles_update_own)
-- and ENABLE/FORCE ROW LEVEL SECURITY remain active unchanged.

-- 3. Secure RPC for completing mandatory one-time onboarding.
--    Note: Accepts NO user_id and NO onboarding_completed parameter.
--          Ownership is derived exclusively from auth.uid().
CREATE OR REPLACE FUNCTION public.complete_user_onboarding(
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_phone_number text
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_first_name text;
  v_middle_name text;
  v_last_name text;
  v_phone_number text;
  v_existing public.profiles;
  v_saved public.profiles;
BEGIN
  -- Require an authenticated Supabase user strictly from JWT auth.uid().
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to complete onboarding.'
      USING ERRCODE = '42501';
  END IF;

  -- Validate and normalize First Name (required, trimmed, 1..100 characters).
  v_first_name := pg_catalog.btrim(COALESCE(p_first_name, ''));
  IF pg_catalog.char_length(v_first_name) < 1 THEN
    RAISE EXCEPTION 'First name is required.'
      USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.char_length(v_first_name) > 100 THEN
    RAISE EXCEPTION 'First name must be 100 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate and normalize optional Middle Name (NULL when blank, max 100 characters).
  v_middle_name := NULLIF(pg_catalog.btrim(COALESCE(p_middle_name, '')), '');
  IF v_middle_name IS NOT NULL AND pg_catalog.char_length(v_middle_name) > 100 THEN
    RAISE EXCEPTION 'Middle name must be 100 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate and normalize optional Last Name (NULL when blank, max 100 characters).
  v_last_name := NULLIF(pg_catalog.btrim(COALESCE(p_last_name, '')), '');
  IF v_last_name IS NOT NULL AND pg_catalog.char_length(v_last_name) > 100 THEN
    RAISE EXCEPTION 'Last name must be 100 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate normalized Indian mobile number (+91 followed by exactly 10 ASCII digits).
  v_phone_number := COALESCE(p_phone_number, '');
  IF v_phone_number !~ '^\+91[0-9]{10}$' THEN
    RAISE EXCEPTION 'Phone number must be in +91XXXXXXXXXX format (10 digits).'
      USING ERRCODE = '22023';
  END IF;

  -- Concurrency-safe first-time insert strictly scoped to auth.uid().
  INSERT INTO public.profiles (
    user_id,
    first_name,
    middle_name,
    last_name,
    phone_number,
    onboarding_completed
  )
  VALUES (
    v_user_id,
    v_first_name,
    v_middle_name,
    v_last_name,
    v_phone_number,
    true
  )
  ON CONFLICT (user_id) DO NOTHING
  RETURNING * INTO v_saved;

  IF FOUND THEN
    RETURN v_saved;
  END IF;

  -- Row already exists for this user; lock it before inspecting completion state.
  SELECT *
  INTO v_existing
  FROM public.profiles AS p
  WHERE p.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unable to save or confirm user profile.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Never overwrite an already completed profile.
  IF v_existing.onboarding_completed IS TRUE
     AND pg_catalog.char_length(pg_catalog.btrim(v_existing.first_name)) >= 1
     AND v_existing.phone_number ~ '^\+91[0-9]{10}$' THEN
    RETURN v_existing;
  END IF;

  -- Complete the existing incomplete profile (before-update trigger preserves created_at
  -- and refreshes updated_at atomically within the same transaction).
  UPDATE public.profiles AS p
  SET
    first_name = v_first_name,
    middle_name = v_middle_name,
    last_name = v_last_name,
    phone_number = v_phone_number,
    onboarding_completed = true
  WHERE p.user_id = v_user_id
  RETURNING * INTO v_saved;

  RETURN v_saved;
END;
$$;

COMMENT ON FUNCTION public.complete_user_onboarding(text, text, text, text) IS
  'Completes mandatory one-time onboarding for auth.uid(). Validates names and +91 phone, preserves completed profiles, and sets onboarding_completed = true atomically.';

-- Lock down RPC execution strictly to authenticated users.
REVOKE ALL ON FUNCTION public.complete_user_onboarding(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_user_onboarding(text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.complete_user_onboarding(text, text, text, text) TO authenticated;
