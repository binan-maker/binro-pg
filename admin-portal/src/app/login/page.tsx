import { redirect } from 'next/navigation';

import { LoginForm } from '@/components/auth/LoginForm';
import { getVerifiedAdmin } from '@/lib/admin/auth';
import { getAdminAuthMode } from '@/lib/env';
import { getServerSupabaseEnv } from '@/lib/supabase/server-env';
import { sanitizeNextPath } from '@/lib/validation/auth';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const verification = await getVerifiedAdmin();

  if (verification.status === 'authorized') {
    redirect('/dashboard');
  }

  if (verification.status === 'unauthorized') {
    redirect('/unauthorized');
  }

  const resolvedParams = await searchParams;
  const nextPath = sanitizeNextPath(resolvedParams.next);
  const envCheck = getServerSupabaseEnv();
  const authMode = getAdminAuthMode();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <LoginForm
        authMode={authMode}
        isConfigured={envCheck.ok}
        nextPath={nextPath}
      />
    </main>
  );
}
