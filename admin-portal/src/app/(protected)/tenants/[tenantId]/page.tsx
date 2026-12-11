import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertCircle, ArrowLeft } from 'lucide-react';

import { TenantDetailView } from '@/components/tenants/TenantDetailView';
import { Surface } from '@/components/ui/surface';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { getTenantDetail } from '@/lib/admin/rpc';
import { uuidSchema } from '@/lib/validation/admin-queries';

export const dynamic = 'force-dynamic';

interface TenantDetailPageProps {
  params: Promise<{ tenantId: string }>;
}

export default async function TenantDetailPage({
  params,
}: TenantDetailPageProps) {
  const { admin } = await requirePlatformAdmin();
  const { tenantId } = await params;

  const parsedId = uuidSchema.safeParse(tenantId);
  if (!parsedId.success) {
    return (
      <Surface className="p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-[#DC2626]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900">
              Invalid Tenant Identifier
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              The requested tenant identifier is not a valid UUID.
            </p>
            <Link
              href="/tenants"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F5C63] hover:text-[#0C4A50]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Tenants Directory
            </Link>
          </div>
        </div>
      </Surface>
    );
  }

  const detail = await getTenantDetail(admin, parsedId.data);
  if (!detail) {
    notFound();
  }

  return <TenantDetailView detail={detail} />;
}
