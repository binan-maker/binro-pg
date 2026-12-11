import Link from 'next/link';
import {
  ArrowLeft,
  BedDouble,
  Building2,
  FileClock,
  History,
  User,
} from 'lucide-react';

import {
  BusinessStatusTag,
  OnboardingStatusTag,
} from '@/components/businesses/StatusHelpers';
import {
  OccupancyStatusTag,
  PropertyStatusTag,
  StayStatusTag,
  TenantStatusTag,
  formatAuditActionLabel,
  formatAuditActorTypeLabel,
  formatRecordSourceLabel,
} from '@/components/tenants/TenantStatusHelpers';
import { StatusTag, Surface } from '@/components/ui/surface';
import {
  formatCountIN,
  formatDateIST,
  formatDateTimeIST,
} from '@/lib/format';
import type { AdminTenantDetail, AdminTenantStayItem } from '@/types/admin';

interface TenantDetailViewProps {
  detail: AdminTenantDetail;
}

const AUDIT_HIDDEN_KEYS = new Set([
  'actor_user_id',
  'created_by',
  'closed_by',
  'owner_user_id',
  'user_id',
]);

function summarizeSafeRecord(
  record: Record<string, unknown> | null | undefined,
): string | null {
  if (!record) {
    return null;
  }
  const entries = Object.entries(record).filter(
    ([key, val]) => !AUDIT_HIDDEN_KEYS.has(key) && val !== undefined,
  );
  if (entries.length === 0) {
    return null;
  }
  return entries
    .map(([key, val]) => {
      if (val === null) return `${key}: null`;
      if (typeof val === 'object') return `${key}: [structured]`;
      return `${key}: ${String(val)}`;
    })
    .join(' · ');
}

function HierarchyTierBadge({
  label,
  active,
}: {
  label: string;
  active: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700">
      <span>{label}:</span>
      <span
        className={
          active
            ? 'font-semibold text-[#16A34A]'
            : 'font-semibold text-slate-500'
        }
      >
        {active ? 'Active' : 'Inactive'}
      </span>
    </span>
  );
}

export function TenantDetailView({ detail }: TenantDetailViewProps) {
  const { tenant, business, property, current_occupancy, stays, audit_logs } =
    detail;

  const tenantSource = formatRecordSourceLabel({
    createdByAdminId: tenant.created_by_admin_id,
    createdByAdminName: tenant.created_by_admin_name,
    importBatchId: tenant.import_batch_id,
  });

  const stayById = new Map<string, AdminTenantStayItem>(
    stays.map((stay) => [stay.stay_id, stay]),
  );

  const hasInactiveOccupancyTier = Boolean(
    current_occupancy &&
      (!current_occupancy.building_is_active ||
        !current_occupancy.floor_is_active ||
        !current_occupancy.room_is_active ||
        !current_occupancy.bed_is_active),
  );

  const propertyLocation = [property.city, property.state]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-6">
      {/* Header & Breadcrumbs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
            <Link
              href="/tenants"
              className="inline-flex items-center gap-1.5 hover:text-[#0F5C63]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Tenants
            </Link>
            {business ? (
              <>
                <span className="text-slate-300">/</span>
                <Link
                  href={`/businesses/${business.id}`}
                  className="hover:text-[#0F5C63]"
                >
                  {business.name}
                </Link>
              </>
            ) : null}
            <span className="text-slate-300">/</span>
            <Link
              href={
                business
                  ? `/tenants?businessId=${business.id}&propertyId=${property.id}`
                  : `/tenants?propertyId=${property.id}`
              }
              className="hover:text-[#0F5C63]"
            >
              {property.name}
            </Link>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {tenant.full_name}
            </h1>
            <TenantStatusTag status={tenant.status} />
            <OccupancyStatusTag occupied={Boolean(current_occupancy)} />
            <StatusTag tone={tenantSource.tone}>{tenantSource.badge}</StatusTag>
          </div>

          <p className="mt-1 font-mono text-xs text-slate-500">
            Tenant ID: {tenant.id}
          </p>
        </div>

        <StatusTag tone="neutral">Read-Only View</StatusTag>
      </div>

      {/* Top 3-Card Summary Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* B. Tenant Profile */}
        <Surface className="p-5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <User className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Tenant Profile
            </h2>
          </div>

          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Full Name</dt>
              <dd className="text-right font-medium text-slate-900">
                {tenant.full_name}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Status</dt>
              <dd>
                <TenantStatusTag status={tenant.status} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Primary Phone</dt>
              <dd className="font-mono text-slate-900">
                {tenant.phone_e164 ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Alternate Phone</dt>
              <dd className="font-mono text-slate-900">
                {tenant.alternate_phone_e164 ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Emergency Contact</dt>
              <dd className="text-right text-slate-900">
                {tenant.emergency_contact_name ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Emergency Phone</dt>
              <dd className="font-mono text-slate-900">
                {tenant.emergency_contact_phone_e164 ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-2.5">
              <dt className="text-slate-500">Record Origin</dt>
              <dd className="text-right">
                <span className="font-medium text-slate-900">
                  {tenantSource.badge}
                </span>
                {tenantSource.adminName ? (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tenantSource.adminName}
                  </p>
                ) : null}
              </dd>
            </div>
            {tenant.import_batch_id ? (
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Import Batch</dt>
                <dd className="font-mono text-[11px] text-slate-700 break-all text-right">
                  {tenant.import_batch_id}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Created</dt>
              <dd className="font-mono tabular-nums text-slate-700">
                {formatDateTimeIST(tenant.created_at)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Last Updated</dt>
              <dd className="font-mono tabular-nums text-slate-700">
                {formatDateTimeIST(tenant.updated_at)}
              </dd>
            </div>
            {tenant.notes ? (
              <div className="border-t border-slate-200 pt-2.5">
                <dt className="text-slate-500">Notes</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words text-slate-800">
                  {tenant.notes}
                </dd>
              </div>
            ) : null}
          </dl>
        </Surface>

        {/* C. Business & Property */}
        <Surface className="p-5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Building2 className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Business &amp; Property
            </h2>
          </div>

          <dl className="mt-4 space-y-2.5 text-xs">
            {business ? (
              <>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Business</dt>
                  <dd className="text-right">
                    <Link
                      href={`/businesses/${business.id}`}
                      className="font-medium text-[#0F5C63] hover:text-[#0C4A50] hover:underline"
                    >
                      {business.name}
                    </Link>
                    {business.legal_name ? (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {business.legal_name}
                      </p>
                    ) : null}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Business Status</dt>
                  <dd className="flex flex-wrap justify-end gap-1.5">
                    <BusinessStatusTag status={business.status} />
                    <OnboardingStatusTag status={business.onboarding_status} />
                  </dd>
                </div>
              </>
            ) : (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600">
                No linked business record found for this property.
              </div>
            )}

            <div className="flex justify-between gap-3 border-t border-slate-200 pt-2.5">
              <dt className="text-slate-500">Property</dt>
              <dd className="text-right font-medium text-slate-900">
                {property.name}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Property Status</dt>
              <dd>
                <PropertyStatusTag status={property.status} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Location</dt>
              <dd className="text-right text-slate-700">
                {propertyLocation || '—'}
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
            {business ? (
              <Link
                href={`/businesses/${business.id}`}
                className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                View Business
              </Link>
            ) : null}
            <Link
              href={
                business
                  ? `/tenants?businessId=${business.id}&propertyId=${property.id}`
                  : `/tenants?propertyId=${property.id}`
              }
              className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-[#0F5C63] hover:bg-slate-50"
            >
              Browse Property Inventory
            </Link>
          </div>
        </Surface>

        {/* D. Current Occupancy */}
        <Surface className="p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <BedDouble
                className="h-4 w-4 text-[#0F5C63]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Current Occupancy
              </h2>
            </div>
            <OccupancyStatusTag occupied={Boolean(current_occupancy)} />
          </div>

          {current_occupancy ? (
            <div className="mt-4 space-y-3 text-xs">
              <dl className="space-y-2.5">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Stay Status</dt>
                  <dd>
                    <StayStatusTag status={current_occupancy.status} />
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Check-in Date</dt>
                  <dd className="font-mono tabular-nums font-medium text-slate-900">
                    {formatDateIST(current_occupancy.check_in_date)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Building</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {current_occupancy.building_name}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Floor</dt>
                  <dd className="text-right text-slate-900">
                    {current_occupancy.floor_label}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Room</dt>
                  <dd className="text-right text-slate-900">
                    {current_occupancy.room_label}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Bed</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {current_occupancy.bed_label}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-slate-200 pt-2.5">
                <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                  Inventory Hierarchy Flags
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <HierarchyTierBadge
                    label="Building"
                    active={current_occupancy.building_is_active}
                  />
                  <HierarchyTierBadge
                    label="Floor"
                    active={current_occupancy.floor_is_active}
                  />
                  <HierarchyTierBadge
                    label="Room"
                    active={current_occupancy.room_is_active}
                  />
                  <HierarchyTierBadge
                    label="Bed"
                    active={current_occupancy.bed_is_active}
                  />
                </div>
                {hasInactiveOccupancyTier ? (
                  <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#92400E]">
                    One or more inventory hierarchy levels are marked inactive;
                    the active stay remains open until vacated or transferred.
                  </p>
                ) : null}
              </div>

              {current_occupancy.notes ? (
                <div className="border-t border-slate-200 pt-2.5">
                  <p className="text-slate-500">Stay Notes</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-slate-800">
                    {current_occupancy.notes}
                  </p>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-4 space-y-2 text-xs leading-relaxed text-slate-600">
              <p className="font-medium text-slate-900">
                No active stay assigned
              </p>
              <p>
                This tenant does not currently occupy an active bed. Review
                historical stays below for prior occupancy or transfers.
              </p>
            </div>
          )}
        </Surface>
      </div>

      {/* E. Stay and Transfer History */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Stay &amp; Transfer History ({formatCountIN(stays.length)})
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Ordered newest first · Read-only
          </span>
        </div>

        {stays.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No stays have been recorded for this tenant yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5">Stay Status</th>
                  <th className="px-4 py-2.5">Check-in → Check-out</th>
                  <th className="px-4 py-2.5">Bed Location</th>
                  <th className="px-4 py-2.5">Transfer Lineage</th>
                  <th className="px-4 py-2.5">Attribution</th>
                  <th className="px-5 py-2.5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {stays.map((stay) => {
                  const isCurrent = stay.status === 'active';
                  const previousStay = stay.previous_stay_id
                    ? stayById.get(stay.previous_stay_id)
                    : undefined;
                  const staySource = formatRecordSourceLabel({
                    createdByAdminId: stay.created_by_admin_id,
                    createdByAdminName: stay.created_by_admin_name,
                    importBatchId: stay.import_batch_id,
                  });

                  return (
                    <tr
                      key={stay.stay_id}
                      className={isCurrent ? 'bg-[#EEF6F7]/40' : undefined}
                    >
                      <td className="px-5 py-3 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <StayStatusTag status={stay.status} />
                          {isCurrent ? (
                            <span className="text-[11px] font-medium text-[#0F5C63]">
                              Current stay
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              Historical
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        <p>{formatDateIST(stay.check_in_date)}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {stay.check_out_date
                            ? `→ ${formatDateIST(stay.check_out_date)}`
                            : '→ Open / Active'}
                        </p>
                      </td>

                      <td className="px-4 py-3 align-top text-slate-800">
                        <p className="font-medium">
                          {stay.building_name} · {stay.floor_label}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          Room {stay.room_label} · Bed{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {stay.bed_label}
                          </span>
                        </p>
                      </td>

                      <td className="px-4 py-3 align-top text-slate-600">
                        {stay.previous_stay_id ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              Transferred from previous stay
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {previousStay
                                ? `${previousStay.building_name} · Room ${previousStay.room_label} · Bed ${previousStay.bed_label}`
                                : `Prior stay ${stay.previous_stay_id.slice(0, 8)}…`}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Initial check-in</span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <StatusTag tone={staySource.tone}>
                            {staySource.badge}
                          </StatusTag>
                          {staySource.adminName ? (
                            <span className="text-[11px] text-slate-600">
                              {staySource.adminName}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-5 py-3 align-top text-slate-700 max-w-xs break-words">
                        {stay.notes ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* F. Tenant-Specific Audit History */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileClock
              className="h-4 w-4 text-[#0F5C63]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Tenant Audit History ({formatCountIN(audit_logs.length)})
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Immutable platform log · Read-only
          </span>
        </div>

        {audit_logs.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No administrative audit events are linked to this tenant, its
            stays, or an import batch.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5">Timestamp (IST)</th>
                  <th className="px-4 py-2.5">Action &amp; Entity</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Structural Summary</th>
                  <th className="px-5 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {audit_logs.map((log) => {
                  const prevSummary = summarizeSafeRecord(log.previous_state);
                  const newSummary = summarizeSafeRecord(log.new_state);
                  const metaSummary = summarizeSafeRecord(log.metadata);

                  return (
                    <tr key={log.id}>
                      <td className="px-5 py-3 align-top font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateTimeIST(log.created_at)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium text-slate-900">
                          {formatAuditActionLabel(log.action)}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {log.action} · {log.entity_type}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium text-slate-800">
                          {formatAuditActorTypeLabel(log.actor_type)}
                        </p>
                        {log.actor_admin_id ? (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {tenant.created_by_admin_id === log.actor_admin_id &&
                            tenant.created_by_admin_name
                              ? tenant.created_by_admin_name
                              : 'Internal Admin'}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] text-slate-600 max-w-md break-words">
                        {prevSummary ? <p>From: {prevSummary}</p> : null}
                        {newSummary ? <p>To: {newSummary}</p> : null}
                        {metaSummary ? <p>Meta: {metaSummary}</p> : null}
                        {!prevSummary && !newSummary && !metaSummary ? '—' : null}
                      </td>
                      <td className="px-5 py-3 align-top text-slate-700">
                        {log.reason ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
}
