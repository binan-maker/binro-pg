# BinRo PG Admin Portal

Standalone private internal administration portal for BinRo PG (`http://localhost:3000`).

## Local Setup

1. Ensure the shared Supabase project is running and Stage 15A migrations are applied.
2. Install dependencies inside `admin-portal`:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env.local` and fill in your local Supabase URL, anon key, and server-only `SUPABASE_SERVICE_ROLE_KEY`:
   ```bash
   cp .env.example .env.local
   ```
4. Start the development server on port 3000:
   ```bash
   npm run dev
   ```

## Security Model

- Browser sessions use HTTP cookies managed by `@supabase/ssr`.
- Every protected page and server action verifies the user via `supabase.auth.getUser()` and resolves `public.admin_get_internal_admin_by_auth_user(p_auth_user_id)` on the server using `SUPABASE_SERVICE_ROLE_KEY`.
- Only `app_private.internal_admins` records with `status = 'active'` and `role = 'platform_admin'` are authorized.
- `SUPABASE_SERVICE_ROLE_KEY` is never exposed to client bundles or `NEXT_PUBLIC_` variables.
