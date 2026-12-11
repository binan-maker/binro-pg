import 'server-only';

import { redirect } from 'next/navigation';
import { cache } from 'react';

import { getAdminServerClient } from '@/lib/supabase/admin-client';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getServerSupabaseEnv } from '@/lib/supabase/server-env';
import type { InternalAdminRow, VerifiedPlatformAdmin } from '@/types/admin';

export type UnauthorizedReason =
  | 'not_admin'
  | 'inactive_status'
  | 'unsupported_role';

export type AdminVerificationResult =
  | {
      status: 'authorized';
      admin: VerifiedPlatformAdmin;
      authUser: {
        id: string;
        email: string | null;
        phone: string | null;
      };
    }
  | {
      status: 'unauthenticated';
    }
  | {
      status: 'unauthorized';
      reason: UnauthorizedReason;
    }
  | {
      status: 'misconfigured';
      missing: string[];
    }
  | {
      status: 'error';
      message: string;
    };

export async function verifyAdminIdentityUncached(): Promise<AdminVerificationResult> {
  const envCheck = getServerSupabaseEnv();
  if (!envCheck.ok) {
    return {
      status: 'misconfigured',
      missing: envCheck.missing,
    };
  }

  let authUserId: string;
  let authUserEmail: string | null = null;
  let authUserPhone: string | null = null;

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();

    if (error) {
      if (error.name === 'AuthRetryableFetchError') {
        return {
          status: 'error',
          message: 'Authentication service is temporarily unreachable.',
        };
      }
      return { status: 'unauthenticated' };
    }

    if (!data.user) {
      return { status: 'unauthenticated' };
    }

    authUserId = data.user.id;
    authUserEmail = data.user.email ?? null;
    authUserPhone = data.user.phone ?? null;
  } catch {
    return {
      status: 'error',
      message: 'Unable to validate the current session with Supabase Auth.',
    };
  }

  try {
    const adminClient = getAdminServerClient();
    const { data, error } = await adminClient.rpc(
      'admin_get_internal_admin_by_auth_user',
      {
        p_auth_user_id: authUserId,
      },
    );

    if (error) {
      return {
        status: 'error',
        message: 'Unable to verify internal administrator privileges.',
      };
    }

    const rows = Array.isArray(data) ? (data as InternalAdminRow[]) : [];
    const record = rows[0] ?? null;

    if (!record || !record.auth_user_id || record.auth_user_id !== authUserId) {
      return { status: 'unauthorized', reason: 'not_admin' };
    }

    if (record.status !== 'active') {
      return { status: 'unauthorized', reason: 'inactive_status' };
    }

    if (record.role !== 'platform_admin') {
      return { status: 'unauthorized', reason: 'unsupported_role' };
    }

    return {
      status: 'authorized',
      admin: {
        id: record.id,
        authUserId: record.auth_user_id,
        displayName: record.display_name,
        role: 'platform_admin',
        status: 'active',
      },
      authUser: {
        id: authUserId,
        email: authUserEmail,
        phone: authUserPhone,
      },
    };
  } catch {
    return {
      status: 'error',
      message: 'Internal administrator verification failed unexpectedly.',
    };
  }
}

export const getVerifiedAdmin = cache(verifyAdminIdentityUncached);

export async function requirePlatformAdmin(): Promise<{
  admin: VerifiedPlatformAdmin;
  authUser: {
    id: string;
    email: string | null;
    phone: string | null;
  };
}> {
  const result = await getVerifiedAdmin();

  if (result.status === 'unauthenticated') {
    redirect('/login');
  }

  if (result.status === 'unauthorized') {
    redirect('/unauthorized');
  }

  if (result.status === 'misconfigured') {
    throw new Error(
      'Portal server configuration is incomplete. Configure admin-portal/.env.local using admin-portal/.env.example.',
    );
  }

  if (result.status === 'error') {
    throw new Error(result.message);
  }

  return {
    admin: result.admin,
    authUser: result.authUser,
  };
}

export async function requirePlatformAdminForApi(): Promise<
  | { ok: true; admin: VerifiedPlatformAdmin }
  | { ok: false; status: 401 | 403 | 503; error: string }
> {
  const result = await verifyAdminIdentityUncached();

  if (result.status === 'unauthenticated') {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  if (result.status === 'unauthorized') {
    return {
      ok: false,
      status: 403,
      error: 'Active platform administrator authorization is required.',
    };
  }

  if (result.status === 'misconfigured' || result.status === 'error') {
    return {
      ok: false,
      status: 503,
      error: 'Administrator verification service is unavailable.',
    };
  }

  return { ok: true, admin: result.admin };
}
