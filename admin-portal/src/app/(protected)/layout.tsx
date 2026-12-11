import { AdminPortalShell } from '@/components/layout/AdminPortalShell';
import { requirePlatformAdmin } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export default async function ProtectedPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { admin } = await requirePlatformAdmin();

  return (
    <AdminPortalShell adminDisplayName={admin.displayName}>
      {children}
    </AdminPortalShell>
  );
}
