import { UpcomingModuleNotice } from '@/components/layout/UpcomingModuleNotice';
import { requirePlatformAdmin } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requirePlatformAdmin();

  return (
    <UpcomingModuleNotice
      title="Portal Settings"
      stage="Scheduled · Stage 15F"
      description="Internal administrator settings and portal configuration controls will be implemented in Stage 15F."
    />
  );
}
