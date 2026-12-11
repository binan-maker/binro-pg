import { StatusTag, type StatusTagProps } from '@/components/ui/surface';

type Tone = NonNullable<StatusTagProps['tone']>;

const TENANT_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' },
  archived: { label: 'Archived', tone: 'neutral' },
};

const STAY_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' },
  vacated: { label: 'Vacated', tone: 'neutral' },
  transferred: { label: 'Transferred', tone: 'brand' },
};

export function TenantStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = TENANT_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function OccupancyStatusTag({ occupied }: { occupied: boolean }) {
  return (
    <StatusTag tone={occupied ? 'brand' : 'neutral'}>
      {occupied ? 'Occupied' : 'Unassigned'}
    </StatusTag>
  );
}

export function StayStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const meta = STAY_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  return <StatusTag tone={meta.tone}>{meta.label}</StatusTag>;
}

export function PropertyStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  return (
    <StatusTag tone={status === 'active' ? 'success' : 'neutral'}>
      {status === 'active' ? 'Active' : status === 'archived' ? 'Archived' : status}
    </StatusTag>
  );
}

export function formatRecordSourceLabel(params: {
  createdByAdminId: string | null;
  createdByAdminName: string | null;
  importBatchId: string | null;
}): { badge: string; tone: Tone; adminName: string | null } {
  if (params.importBatchId) {
    return {
      badge: 'Admin Import',
      tone: 'brand',
      adminName: params.createdByAdminName ?? 'Internal Admin',
    };
  }
  if (params.createdByAdminId || params.createdByAdminName) {
    return {
      badge: 'Internal Admin',
      tone: 'brand',
      adminName: params.createdByAdminName ?? 'Internal Admin',
    };
  }
  return {
    badge: 'Owner / Warden App',
    tone: 'neutral',
    adminName: null,
  };
}

export function formatAuditActorTypeLabel(actorType: string): string {
  switch (actorType) {
    case 'internal_admin':
    case 'platform_admin':
      return 'Internal Admin';
    case 'owner':
      return 'Owner';
    case 'warden':
      return 'Warden';
    case 'system':
      return 'System';
    default:
      return actorType.replaceAll('_', ' ');
  }
}

export function formatAuditActionLabel(action: string): string {
  switch (action) {
    case 'tenant_created_by_admin':
      return 'Tenant Created by Admin';
    case 'tenant_stay_created_by_admin':
      return 'Tenant Stay Created by Admin';
    case 'tenant_bulk_import_committed':
      return 'Bulk Import Committed';
    default:
      return action;
  }
}
