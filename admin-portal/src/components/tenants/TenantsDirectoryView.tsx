'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Info,
  Search,
  Users,
  X,
} from 'lucide-react';

import { BusinessStatusTag } from '@/components/businesses/StatusHelpers';
import { PropertyInventoryBrowser } from '@/components/tenants/PropertyInventoryBrowser';
import {
  OccupancyStatusTag,
  PropertyStatusTag,
  TenantStatusTag,
  formatRecordSourceLabel,
} from '@/components/tenants/TenantStatusHelpers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusTag, Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateIST } from '@/lib/format';
import type {
  AdminBusinessDetail,
  AdminBusinessListItem,
  AdminTenantListItem,
  PropertyInventoryBedItem,
  TenantOccupancyFilter,
  TenantStatus,
} from '@/types/admin';

interface TenantsDirectoryViewProps {
  tenants: AdminTenantListItem[];
  businesses: AdminBusinessListItem[];
  businessProperties: AdminBusinessDetail['properties'];
  businessId: string;
  propertyId: string;
  invalidBusinessId: boolean;
  invalidPropertyId: boolean;
  status: TenantStatus | null;
  occupancy: TenantOccupancyFilter | null;
  search: string;
  page: number;
  limit: number;
  totalCount: number;
  inventoryBeds: PropertyInventoryBedItem[];
  inventoryError: string | null;
  includeInactiveBeds: boolean;
}

const TENANT_STATUS_OPTIONS: Array<{
  label: string;
  value: TenantStatus | '';
}> = [
  { label: 'All Statuses', value: '' },
  { label: 'Active', value: 'active' },
  { label: 'Archived', value: 'archived' },
];

const OCCUPANCY_OPTIONS: Array<{
  label: string;
  value: TenantOccupancyFilter | '';
}> = [
  { label: 'All Occupancy', value: '' },
  { label: 'Occupied', value: 'occupied' },
  { label: 'Unassigned', value: 'unassigned' },
];

export function TenantsDirectoryView({
  tenants,
  businesses,
  businessProperties,
  businessId,
  propertyId,
  invalidBusinessId,
  invalidPropertyId,
  status,
  occupancy,
  search,
  page,
  limit,
  totalCount,
  inventoryBeds,
  inventoryError,
  includeInactiveBeds,
}: TenantsDirectoryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [searchValue, setSearchValue] = useState(search);
  const [prevSearch, setPrevSearch] = useState(search);
  const [propertyIdInput, setPropertyIdInput] = useState(propertyId);
  const [prevPropertyId, setPrevPropertyId] = useState(propertyId);

  if (search !== prevSearch) {
    setPrevSearch(search);
    setSearchValue(search);
  }

  if (propertyId !== prevPropertyId) {
    setPrevPropertyId(propertyId);
    setPropertyIdInput(propertyId);
  }

  const updateQuery = (next: {
    businessId?: string;
    propertyId?: string;
    status?: TenantStatus | '';
    occupancy?: TenantOccupancyFilter | '';
    search?: string;
    page?: number;
    limit?: number;
    includeInactive?: boolean;
  }) => {
    const params = new URLSearchParams();
    const resolvedBiz =
      next.businessId !== undefined ? next.businessId.trim() : businessId.trim();
    const resolvedProp =
      next.propertyId !== undefined ? next.propertyId.trim() : propertyId.trim();
    const resolvedStatus =
      next.status !== undefined ? next.status : (status ?? '');
    const resolvedOccupancy =
      next.occupancy !== undefined ? next.occupancy : (occupancy ?? '');
    const resolvedSearch =
      next.search !== undefined ? next.search.trim() : search.trim();
    const resolvedPage = next.page ?? page;
    const resolvedLimit = next.limit ?? limit;
    const resolvedIncludeInactive =
      next.includeInactive !== undefined
        ? next.includeInactive
        : includeInactiveBeds;

    if (resolvedBiz) {
      params.set('businessId', resolvedBiz);
    }
    if (resolvedProp) {
      params.set('propertyId', resolvedProp);
    }
    if (resolvedStatus) {
      params.set('status', resolvedStatus);
    }
    if (resolvedOccupancy && resolvedOccupancy !== 'all') {
      params.set('occupancy', resolvedOccupancy);
    }
    if (resolvedSearch) {
      params.set('search', resolvedSearch);
    }
    if (resolvedPage > 1) {
      params.set('page', String(resolvedPage));
    }
    if (resolvedLimit !== 25) {
      params.set('limit', String(resolvedLimit));
    }
    if (resolvedProp && !resolvedIncludeInactive) {
      params.set('includeInactive', 'false');
    }

    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `/tenants?${qs}` : '/tenants');
    });
  };

  // Debounce live search edits while preserving manual Enter submission
  useEffect(() => {
    const trimmedInput = searchValue.trim();
    const trimmedCurrent = search.trim();
    if (trimmedInput === trimmedCurrent) {
      return;
    }

    const handle = window.setTimeout(() => {
      updateQuery({ search: trimmedInput, page: 1 });
    }, 350);

    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchValue]);

  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const offset = (page - 1) * limit;
  const showingFrom = totalCount === 0 ? 0 : offset + 1;
  const showingTo = Math.min(offset + tenants.length, totalCount);
  const hasFilters = Boolean(
    businessId.trim() ||
      propertyId.trim() ||
      status ||
      (occupancy && occupancy !== 'all') ||
      search.trim() ||
      invalidBusinessId ||
      invalidPropertyId,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Tenants Directory
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Read-only operational directory of PG tenants, bed assignments,
            admin attribution, and property bed occupancy.
          </p>
        </div>
        <StatusTag tone="neutral">Read-Only View</StatusTag>
      </div>

      {/* Scope Notice */}
      <Surface className="p-4">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            Select a business to browse its linked properties, or filter by a
            specific Property UUID to inspect its configured bed inventory and
            active occupancy. Tenant creation, editing, and transfers remain
            locked in this read-only module.
          </p>
        </div>
      </Surface>

      {invalidBusinessId || invalidPropertyId ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#DC2626]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {invalidBusinessId && invalidPropertyId
              ? 'The provided businessId and propertyId filter parameters were not valid UUIDs and were ignored.'
              : invalidBusinessId
                ? 'The provided businessId filter parameter was not a valid UUID and was ignored.'
                : 'The provided propertyId filter parameter was not a valid UUID and was ignored.'}
          </span>
        </div>
      ) : null}

      {/* Filters */}
      <Surface className="p-4">
        <div className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                updateQuery({ search: searchValue.trim(), page: 1 });
              }}
              className="relative flex-1 max-w-md"
            >
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchValue}
                maxLength={120}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search name, phone, property, business, room, or bed..."
                aria-label="Search tenants"
                className="pl-9 pr-9"
              />
              {searchValue ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchValue('');
                    updateQuery({ search: '', page: 1 });
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by tenant status"
                value={status ?? ''}
                onChange={(event) =>
                  updateQuery({
                    status: event.target.value as TenantStatus | '',
                    page: 1,
                  })
                }
                disabled={isPending}
                className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#0F5C63] focus:outline-none"
              >
                {TENANT_STATUS_OPTIONS.map((option) => (
                  <option key={option.value || 'all'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by occupancy status"
                value={occupancy ?? ''}
                onChange={(event) =>
                  updateQuery({
                    occupancy: event.target.value as TenantOccupancyFilter | '',
                    page: 1,
                  })
                }
                disabled={isPending}
                className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#0F5C63] focus:outline-none"
              >
                {OCCUPANCY_OPTIONS.map((option) => (
                  <option key={option.value || 'all'} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Rows per page"
                value={String(limit)}
                disabled={isPending}
                onChange={(event) =>
                  updateQuery({
                    limit: Number(event.target.value),
                    page: 1,
                  })
                }
                className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 tabular-nums focus:border-[#0F5C63] focus:outline-none"
              >
                <option value="25">25 / page</option>
                <option value="50">50 / page</option>
                <option value="100">100 / page</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-slate-200 pt-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              {businesses.length > 0 ? (
                <select
                  aria-label="Filter by business"
                  value={
                    businesses.some((b) => b.id === businessId)
                      ? businessId
                      : ''
                  }
                  onChange={(event) => {
                    const nextBusinessId = event.target.value;
                    setPropertyIdInput('');
                    updateQuery({
                      businessId: nextBusinessId,
                      propertyId: '',
                      page: 1,
                    });
                  }}
                  disabled={isPending}
                  className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#0F5C63] focus:outline-none sm:max-w-[260px]"
                >
                  <option value="">All Businesses</option>
                  {businesses.map((biz) => (
                    <option key={biz.id} value={biz.id}>
                      {biz.name}
                    </option>
                  ))}
                </select>
              ) : null}

              {businessId && businessProperties.length > 0 ? (
                <select
                  aria-label="Filter by property"
                  value={
                    businessProperties.some((p) => p.id === propertyId)
                      ? propertyId
                      : ''
                  }
                  onChange={(event) =>
                    updateQuery({
                      propertyId: event.target.value,
                      page: 1,
                    })
                  }
                  disabled={isPending}
                  className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#0F5C63] focus:outline-none sm:max-w-[260px]"
                >
                  <option value="">All Properties in Business</option>
                  {businessProperties.map((prop) => (
                    <option key={prop.id} value={prop.id}>
                      {prop.name} ({prop.status})
                    </option>
                  ))}
                </select>
              ) : null}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  updateQuery({ propertyId: propertyIdInput, page: 1 });
                }}
                className="flex flex-1 items-center gap-2 min-w-[240px] max-w-md"
              >
                <Input
                  type="text"
                  value={propertyIdInput}
                  onChange={(event) => setPropertyIdInput(event.target.value)}
                  placeholder={
                    businessId
                      ? 'Or filter by Property UUID...'
                      : 'Filter by Property UUID (select a business for list)...'
                  }
                  aria-label="Filter by Property UUID"
                  className="h-9 font-mono text-xs"
                />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                >
                  Apply
                </Button>
              </form>
            </div>

            {hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  setSearchValue('');
                  setPropertyIdInput('');
                  updateQuery({
                    businessId: '',
                    propertyId: '',
                    status: '',
                    occupancy: '',
                    search: '',
                    page: 1,
                    includeInactive: true,
                  });
                }}
              >
                Reset Filters
              </Button>
            ) : null}
          </div>
        </div>
      </Surface>

      {/* Results Table */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <p className="text-xs font-medium text-slate-600 tabular-nums">
            {isPending
              ? 'Updating tenants directory...'
              : totalCount === 0
                ? 'No matching tenants'
                : `Showing ${formatCountIN(showingFrom)}–${formatCountIN(showingTo)} of ${formatCountIN(totalCount)} ${totalCount === 1 ? 'tenant' : 'tenants'}`}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchValue('');
                setPropertyIdInput('');
                updateQuery({
                  businessId: '',
                  propertyId: '',
                  status: '',
                  occupancy: '',
                  search: '',
                  page: 1,
                  includeInactive: true,
                });
              }}
              className="text-xs font-medium text-[#0F5C63] hover:text-[#0C4A50] cursor-pointer"
            >
              Clear Filters
            </button>
          ) : null}
        </div>

        {tenants.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              {hasFilters
                ? 'No tenants match your current filters'
                : 'No tenants recorded yet'}
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">
              {hasFilters
                ? 'Try clearing your search query or adjusting the business, property, status, or occupancy filters.'
                : 'Tenant records created by PG owners, wardens, or administrative onboarding imports will appear here.'}
            </p>
            {hasFilters ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchValue('');
                    setPropertyIdInput('');
                    updateQuery({
                      businessId: '',
                      propertyId: '',
                      status: '',
                      occupancy: '',
                      search: '',
                      page: 1,
                      includeInactive: true,
                    });
                  }}
                >
                  Clear Filters
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Tenant</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Attribution</th>
                  <th className="px-4 py-3">Business &amp; Property</th>
                  <th className="px-4 py-3">Current Occupancy</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {tenants.map((row) => {
                  const source = formatRecordSourceLabel({
                    createdByAdminId: row.created_by_admin_id,
                    createdByAdminName: row.created_by_admin_name,
                    importBatchId: row.import_batch_id,
                  });
                  const locationParts = [
                    row.building_name,
                    row.floor_label,
                    row.room_label ? `Room ${row.room_label}` : null,
                    row.bed_label ? `Bed ${row.bed_label}` : null,
                  ].filter(Boolean);

                  return (
                    <tr
                      key={row.tenant_id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-5 py-3.5 align-top">
                        <Link
                          href={`/tenants/${row.tenant_id}`}
                          className="font-semibold text-slate-900 hover:text-[#0F5C63]"
                        >
                          {row.full_name}
                        </Link>
                        {row.phone_e164 ? (
                          <p className="mt-0.5 font-mono text-xs text-slate-600">
                            {row.phone_e164}
                          </p>
                        ) : row.alternate_phone_e164 ? (
                          <p className="mt-0.5 font-mono text-xs text-slate-600">
                            Alt: {row.alternate_phone_e164}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-slate-400">
                            No phone on file
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <TenantStatusTag status={row.status} />
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <StatusTag tone={source.tone}>
                            {source.badge}
                          </StatusTag>
                          {source.adminName ? (
                            <span className="text-xs text-slate-600">
                              {source.adminName}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {row.business_id && row.business_name ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/businesses/${row.business_id}`}
                              className="font-medium text-slate-900 hover:text-[#0F5C63]"
                            >
                              {row.business_name}
                            </Link>
                            {row.business_status ? (
                              <BusinessStatusTag status={row.business_status} />
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">
                            Unlinked business
                          </span>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                          <span>{row.property_name}</span>
                          {row.property_status !== 'active' ? (
                            <PropertyStatusTag status={row.property_status} />
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <OccupancyStatusTag occupied={row.has_active_stay} />
                          {row.has_active_stay ? (
                            <>
                              {locationParts.length > 0 ? (
                                <p className="text-xs text-slate-700">
                                  {locationParts.join(' · ')}
                                </p>
                              ) : null}
                              {row.check_in_date ? (
                                <p className="font-mono text-[11px] tabular-nums text-slate-500">
                                  Check-in: {formatDateIST(row.check_in_date)}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateIST(row.created_at)}
                      </td>

                      <td className="px-5 py-3.5 text-right align-top">
                        <Link
                          href={`/tenants/${row.tenant_id}`}
                          className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                        >
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-col gap-2 border-t border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-xs tabular-nums text-slate-600">
            Showing {formatCountIN(showingFrom)}–{formatCountIN(showingTo)} of{' '}
            {formatCountIN(totalCount)} · Page {formatCountIN(page)} of{' '}
            {formatCountIN(totalPages)}
          </p>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending || page <= 1}
              onClick={() => updateQuery({ page: page - 1 })}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending || page >= totalPages}
              onClick={() => updateQuery({ page: page + 1 })}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </Surface>

      {/* Embedded Read-Only Property Bed & Occupancy Browser */}
      {propertyId ? (
        <PropertyInventoryBrowser
          propertyId={propertyId}
          beds={inventoryBeds}
          inventoryError={inventoryError}
          includeInactive={includeInactiveBeds}
          isUpdating={isPending}
          onToggleIncludeInactive={(nextIncludeInactive) =>
            updateQuery({ includeInactive: nextIncludeInactive })
          }
        />
      ) : null}
    </div>
  );
}
