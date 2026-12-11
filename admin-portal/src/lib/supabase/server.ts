import 'server-only';

import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

import { getPublicSupabaseConfig } from '@/lib/env';

export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const config = getPublicSupabaseConfig();
  if (!config) {
    throw new Error(
      'Supabase public configuration is missing (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).',
    );
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot mutate response cookies directly;
          // proxy.ts handles cookie refresh on navigation requests.
        }
      },
    },
  });
}
