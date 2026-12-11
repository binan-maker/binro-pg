export type AdminAuthMode = 'email_password' | 'phone_otp' | 'both';

export interface PublicSupabaseConfig {
  url: string;
  anonKey: string;
}

export function getAdminAuthMode(): AdminAuthMode {
  const raw = process.env.NEXT_PUBLIC_ADMIN_AUTH_MODE?.trim().toLowerCase();
  if (raw === 'phone_otp' || raw === 'both' || raw === 'email_password') {
    return raw;
  }
  return 'email_password';
}

export function getPublicSupabaseConfig(): PublicSupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}
