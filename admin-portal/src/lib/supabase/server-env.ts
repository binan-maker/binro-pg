import 'server-only';

import { getPublicSupabaseConfig } from '@/lib/env';

export interface ServerSupabaseEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

export function getServerSupabaseEnv():
  | { ok: true; env: ServerSupabaseEnv }
  | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const publicConfig = getPublicSupabaseConfig();

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
    missing.push('NEXT_PUBLIC_SUPABASE_URL');
  } else if (!publicConfig) {
    missing.push('NEXT_PUBLIC_SUPABASE_URL (invalid URL)');
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    missing.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  }

  if (missing.length > 0 || !publicConfig || !serviceRoleKey) {
    return {
      ok: false,
      missing,
    };
  }

  return {
    ok: true,
    env: {
      url: publicConfig.url,
      anonKey: publicConfig.anonKey,
      serviceRoleKey,
    },
  };
}
