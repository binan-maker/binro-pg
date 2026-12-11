'use server';

import { redirect } from 'next/navigation';

import { verifyAdminIdentityUncached } from '@/lib/admin/auth';
import { getAdminAuthMode } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getServerSupabaseEnv } from '@/lib/supabase/server-env';
import {
  emailPasswordLoginSchema,
  phoneOtpSendSchema,
  phoneOtpVerifySchema,
  sanitizeNextPath,
} from '@/lib/validation/auth';

export interface LoginActionState {
  status: 'idle' | 'error' | 'otp_sent';
  message: string | null;
  phoneE164?: string | null;
}

export async function loginWithPasswordAction(
  _prevState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const mode = getAdminAuthMode();
  if (mode === 'phone_otp') {
    return {
      status: 'error',
      message: 'Email and password sign-in is disabled by configuration.',
    };
  }

  const envCheck = getServerSupabaseEnv();
  if (!envCheck.ok) {
    return {
      status: 'error',
      message:
        'Portal authentication is not configured. Check admin-portal/.env.local.',
    };
  }

  const parsed = emailPasswordLoginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Invalid login details.',
    };
  }

  const nextPath = sanitizeNextPath(
    typeof formData.get('next') === 'string'
      ? (formData.get('next') as string)
      : null,
  );

  const supabase = await createSupabaseServerClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (signInError) {
    return {
      status: 'error',
      message: 'Invalid credentials or unauthorized account.',
    };
  }

  const verification = await verifyAdminIdentityUncached();

  if (verification.status === 'authorized') {
    redirect(nextPath);
  }

  // Never retain an active browser session for non-admin, inactive, or support_admin users.
  await supabase.auth.signOut();

  if (verification.status === 'unauthorized') {
    redirect('/unauthorized');
  }

  return {
    status: 'error',
    message:
      verification.status === 'error'
        ? verification.message
        : 'Unable to verify administrator privileges.',
  };
}

export async function sendAdminPhoneOtpAction(
  _prevState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const mode = getAdminAuthMode();
  if (mode === 'email_password') {
    return {
      status: 'error',
      message: 'Phone OTP sign-in is disabled by configuration.',
    };
  }

  const envCheck = getServerSupabaseEnv();
  if (!envCheck.ok) {
    return {
      status: 'error',
      message:
        'Portal authentication is not configured. Check admin-portal/.env.local.',
    };
  }

  const parsed = phoneOtpSendSchema.safeParse({
    phone: formData.get('phone'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Invalid mobile number.',
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    phone: parsed.data.phone,
    options: {
      // Never auto-provision new auth users from the admin portal login screen.
      shouldCreateUser: false,
    },
  });

  if (error) {
    return {
      status: 'error',
      message: 'Unable to send OTP for this mobile number.',
    };
  }

  return {
    status: 'otp_sent',
    message: 'Enter the 6-digit verification code sent to your mobile number.',
    phoneE164: parsed.data.phone,
  };
}

export async function verifyAdminPhoneOtpAction(
  _prevState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const mode = getAdminAuthMode();
  if (mode === 'email_password') {
    return {
      status: 'error',
      message: 'Phone OTP sign-in is disabled by configuration.',
    };
  }

  const envCheck = getServerSupabaseEnv();
  if (!envCheck.ok) {
    return {
      status: 'error',
      message:
        'Portal authentication is not configured. Check admin-portal/.env.local.',
    };
  }

  const parsed = phoneOtpVerifySchema.safeParse({
    phone: formData.get('phone'),
    token: formData.get('token'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Invalid OTP code.',
      phoneE164:
        typeof formData.get('phone') === 'string'
          ? (formData.get('phone') as string)
          : null,
    };
  }

  const nextPath = sanitizeNextPath(
    typeof formData.get('next') === 'string'
      ? (formData.get('next') as string)
      : null,
  );

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({
    phone: parsed.data.phone,
    token: parsed.data.token,
    type: 'sms',
  });

  if (error) {
    return {
      status: 'error',
      message: 'Invalid or expired verification code.',
      phoneE164: parsed.data.phone,
    };
  }

  const verification = await verifyAdminIdentityUncached();

  if (verification.status === 'authorized') {
    redirect(nextPath);
  }

  await supabase.auth.signOut();

  if (verification.status === 'unauthorized') {
    redirect('/unauthorized');
  }

  return {
    status: 'error',
    message:
      verification.status === 'error'
        ? verification.message
        : 'Unable to verify administrator privileges.',
  };
}

export async function logoutAction(): Promise<void> {
  const envCheck = getServerSupabaseEnv();
  if (envCheck.ok) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Always redirect to /login even if upstream auth revocation fails.
    }
  }
  redirect('/login');
}
