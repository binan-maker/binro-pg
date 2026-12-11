import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';

import { logoutAction } from '@/app/actions/auth';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { getVerifiedAdmin } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export default async function UnauthorizedPage() {
  const verification = await getVerifiedAdmin();

  if (verification.status === 'authorized') {
    redirect('/dashboard');
  }

  const hasActiveAuthSession = verification.status === 'unauthorized';

  const detailText =
    verification.status === 'unauthorized' &&
    verification.reason === 'inactive_status'
      ? 'Your internal administrator account is currently suspended or revoked.'
      : verification.status === 'unauthorized' &&
          verification.reason === 'unsupported_role'
        ? 'Your internal administrator role is not permitted to access this portal. Active platform_admin privileges are required.'
        : 'This account is not authorized for the BinRo PG Admin Portal. Only active internal platform administrators are permitted.';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <Surface className="w-full max-w-[440px] p-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-[#DC2626]">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Access Restricted
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {detailText}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
          {hasActiveAuthSession ? (
            <form action={logoutAction}>
              <Button type="submit" variant="default">
                Sign Out &amp; Switch Account
              </Button>
            </form>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-10 items-center justify-center rounded-md bg-[#0F5C63] px-4 text-sm font-medium text-white hover:bg-[#0C4A50]"
            >
              Return to Sign In
            </Link>
          )}
        </div>
      </Surface>
    </main>
  );
}
