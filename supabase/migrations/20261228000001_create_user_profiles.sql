-- BinRo PG: Mandatory one-time user onboarding profile table and strict RLS policies.
-- Purpose: Store each authenticated user's onboarding profile (name and India +91 phone)
-- strictly scoped to auth.users(id) with zero cross-account or anonymous access.

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name text NOT NULL CHECK (
    char_length(btrim(first_name)) >= 1
    AND char_length(btrim(first_name)) <= 100
  ),
  middle_name text NULL CHECK (
    middle_name IS NULL
    OR (
      char_length(btrim(middle_name)) >= 1
      AND char_length(btrim(middle_name)) <= 100
    )
  ),
  last_name text NULL CHECK (
    last_name IS NULL
    OR (
      char_length(btrim(last_name)) >= 1
      AND char_length(btrim(last_name)) <= 100
    )
  ),
  phone_number text NOT NULL CHECK (
    phone_number ~ '^\+91[0-9]{10}$'
  ),
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_completed_requires_valid_fields CHECK (
    onboarding_completed = false
    OR (
      char_length(btrim(first_name)) >= 1
      AND phone_number ~ '^\+91[0-9]{10}$'
    )
  )
);

COMMENT ON TABLE public.profiles IS
  'One-to-one onboarding profile for each authenticated BinRo PG user.';
COMMENT ON COLUMN public.profiles.user_id IS
  'Owner user ID matching auth.users(id). Immutable primary key.';
COMMENT ON COLUMN public.profiles.phone_number IS
  'Normalized Indian mobile number stored in E.164 format (+91XXXXXXXXXX).';
COMMENT ON COLUMN public.profiles.onboarding_completed IS
  'True only after validated onboarding details have been saved for this user.';

-- Keep updated_at current and prevent ownership or created_at tampering on update.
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

  NEW.created_at := OLD.created_at;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_before_update ON public.profiles;
CREATE TRIGGER trg_profiles_before_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_profiles_before_update();

-- Lock down table privileges: no anonymous or public access, no client deletes.
REVOKE ALL ON TABLE public.profiles FROM PUBLIC;
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

-- Enable and force Row Level Security.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS profiles_update_own
  ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
