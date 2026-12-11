import { UpcomingModuleNotice } from '@/components/layout/UpcomingModuleNotice';
import { requirePlatformAdmin } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export default async function AuditLogsPage() {
  await requirePlatformAdmin();

  return (
    <UpcomingModuleNotice
      title="Platform Audit Logs"
      stage="Scheduled · Stage 15E"
      description="Immutable platform audit trail inspection and filtering across businesses and properties will be implemented in Stage 15E."
    />
  );
}
