import { DashboardOverviewView } from '@/components/dashboard/DashboardOverviewView';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { fetchPortalOverview } from '@/lib/admin/rpc';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { admin } = await requirePlatformAdmin();
  const overview = await fetchPortalOverview(admin);

  return <DashboardOverviewView overview={overview} />;
}
