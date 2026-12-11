'use client';

import { useActionState, useState } from 'react';
import { AlertCircle, KeyRound, LockKeyhole, Phone } from 'lucide-react';

import {
  loginWithPasswordAction,
  sendAdminPhoneOtpAction,
  verifyAdminPhoneOtpAction,
  type LoginActionState,
} from '@/app/actions/auth';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Surface } from '@/components/ui/surface';
import type { AdminAuthMode } from '@/lib/env';

const initialState: LoginActionState = {
  status: 'idle',
  message: null,
  phoneE164: null,
};

interface LoginFormProps {
  authMode: AdminAuthMode;
  isConfigured: boolean;
  nextPath: string;
}

export function LoginForm({
  authMode,
  isConfigured,
  nextPath,
}: LoginFormProps) {
  const [activeTab, setActiveTab] = useState<'email_password' | 'phone_otp'>(
    authMode === 'phone_otp' ? 'phone_otp' : 'email_password',
  );
  const [phoneInput, setPhoneInput] = useState('');

  const [passwordState, passwordFormAction, isPasswordPending] =
    useActionState(loginWithPasswordAction, initialState);
  const [otpSendState, otpSendAction, isSendingOtp] = useActionState(
    sendAdminPhoneOtpAction,
    initialState,
  );
  const [otpVerifyState, otpVerifyAction, isVerifyingOtp] = useActionState(
    verifyAdminPhoneOtpAction,
    initialState,
  );

  const showOtpVerifyStep =
    otpSendState.status === 'otp_sent' || Boolean(otpVerifyState.phoneE164);
  const resolvedPhone =
    otpVerifyState.phoneE164 ?? otpSendState.phoneE164 ?? phoneInput;

  return (
    <Surface className="w-full max-w-[420px] p-7">
      <div className="mb-6 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#0F5C63] text-white">
          <LockKeyhole className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            BinRo PG Admin
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Private internal operations portal
          </p>
        </div>
      </div>

      {!isConfigured ? (
        <div
          role="alert"
          className="mb-5 rounded-md border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
        >
          <p className="font-semibold text-[#D97706]">
            Local portal environment is not configured
          </p>
          <p className="mt-1 leading-relaxed text-slate-700">
            Copy <code className="font-mono">admin-portal/.env.example</code> to{' '}
            <code className="font-mono">admin-portal/.env.local</code> and
            populate the required Supabase URL, anon key, and server key.
          </p>
        </div>
      ) : null}

      {authMode === 'both' ? (
        <div
          role="tablist"
          aria-label="Sign-in method"
          className="mb-5 grid grid-cols-2 gap-1 rounded-md border border-slate-200 bg-slate-50 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'email_password'}
            onClick={() => setActiveTab('email_password')}
            className={`flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'email_password'
                ? 'bg-white text-[#0F5C63] border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Email &amp; Password
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'phone_otp'}
            onClick={() => setActiveTab('phone_otp')}
            className={`flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'phone_otp'
                ? 'bg-white text-[#0F5C63] border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            Mobile OTP
          </button>
        </div>
      ) : null}

      {activeTab === 'email_password' ? (
        <form action={passwordFormAction} className="space-y-4">
          <input type="hidden" name="next" value={nextPath} />

          <div className="space-y-1.5">
            <Label htmlFor="admin-email">Admin Email</Label>
            <Input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={!isConfigured || isPasswordPending}
              placeholder="admin@binro.in"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-password">Password</Label>
            <Input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              disabled={!isConfigured || isPasswordPending}
              placeholder="Enter password"
            />
          </div>

          {passwordState.status === 'error' && passwordState.message ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{passwordState.message}</span>
            </div>
          ) : null}

          <Button
            type="submit"
            disabled={!isConfigured || isPasswordPending}
            className="w-full"
          >
            {isPasswordPending ? 'Verifying session...' : 'Sign in to Admin Portal'}
          </Button>
        </form>
      ) : !showOtpVerifyStep ? (
        <form action={otpSendAction} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-phone">Registered Indian Mobile (+91)</Label>
            <Input
              id="admin-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              value={phoneInput}
              onChange={(event) => setPhoneInput(event.target.value)}
              disabled={!isConfigured || isSendingOtp}
              placeholder="+91 98765 43210"
            />
          </div>

          {otpSendState.status === 'error' && otpSendState.message ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{otpSendState.message}</span>
            </div>
          ) : null}

          <Button
            type="submit"
            disabled={!isConfigured || isSendingOtp}
            className="w-full"
          >
            {isSendingOtp ? 'Sending code...' : 'Send Verification Code'}
          </Button>
        </form>
      ) : (
        <form action={otpVerifyAction} className="space-y-4">
          <input type="hidden" name="next" value={nextPath} />
          <input type="hidden" name="phone" value={resolvedPhone} />

          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            Verification code sent to{' '}
            <span className="font-mono font-medium text-slate-900">
              {resolvedPhone}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-otp">6-Digit OTP</Label>
            <Input
              id="admin-otp"
              name="token"
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoComplete="one-time-code"
              required
              disabled={!isConfigured || isVerifyingOtp}
              placeholder="123456"
              className="font-mono tracking-widest"
            />
          </div>

          {otpVerifyState.status === 'error' && otpVerifyState.message ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{otpVerifyState.message}</span>
            </div>
          ) : null}

          <Button
            type="submit"
            disabled={!isConfigured || isVerifyingOtp}
            className="w-full"
          >
            {isVerifyingOtp ? 'Verifying code...' : 'Verify & Sign In'}
          </Button>
        </form>
      )}

      <div className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500">
        Access is restricted to provisioned active{' '}
        <span className="font-mono text-slate-700">platform_admin</span>{' '}
        accounts. Self-registration is disabled.
      </div>
    </Surface>
  );
}
