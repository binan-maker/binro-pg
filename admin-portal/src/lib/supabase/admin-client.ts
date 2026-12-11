import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { getServerSupabaseEnv } from '@/lib/supabase/server-env';

let adminClientInstance: SupabaseClient | null = null;

export function getAdminServerClient(): SupabaseClient {
  if (adminClientInstance) {
    return adminClientInstance;
  }

  const envResult = getServerSupabaseEnv();
  if (!envResult.ok) {
    throw new Error(
      `Admin server client configuration is incomplete: missing ${envResult.missing.join(', ')}.`,
    );
  }

  adminClientInstance = createClient(
    envResult.env.url,
    envResult.env.serviceRoleKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    },
  );

  return adminClientInstance;
}
