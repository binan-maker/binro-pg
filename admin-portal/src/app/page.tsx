import { redirect } from 'next/navigation';

import { getVerifiedAdmin } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export default async function RootPage() {
  const result = await getVerifiedAdmin();

  if (result.status === 'authorized') {
    redirect('/dashboard');
  }

  if (result.status === 'unauthorized') {
    redirect('/unauthorized');
  }

  redirect('/login');
}
