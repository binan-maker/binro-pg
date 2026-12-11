'use client';

import { AlertTriangle, RotateCw } from 'lucide-react';

import { logoutAction } from '@/app/actions/auth';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';

export default function ProtectedPortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <Surface className="w-full max-w-[480px] p-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-[#D97706]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Portal Data Unavailable
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {error.message ||
                'Unable to verify administrator session or load portal data.'}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
          <Button type="button" onClick={reset}>
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </Button>
          <form action={logoutAction}>
            <Button type="submit" variant="outline">
              Sign Out
            </Button>
          </form>
        </div>
      </Surface>
    </main>
  );
}
