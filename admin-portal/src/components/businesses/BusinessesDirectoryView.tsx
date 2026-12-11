'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
} from 'lucide-react';

import { CreateBusinessModal } from '@/components/businesses/CreateBusinessModal';
import {
  AccessPolicyTag,
  BusinessStatusTag,
  OnboardingStatusTag,
  SubscriptionStatusTag,
} from '@/components/businesses/StatusHelpers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateIST } from '@/lib/format';
import type { AdminBusinessListItem, BusinessStatus } from '@/types/admin';

interface BusinessesDirectoryViewProps {
  businesses: AdminBusinessListItem[];
  search: string;
  status: BusinessStatus | null;
  page: number;
  limit: number;
  totalCount: number;
}

const STATUS_FILTERS: Array<{
  label: string;
  value: BusinessStatus | '';
}> = [
  { label: 'All Statuses', value: '' },
  { label: 'Pending Owner', value: 'pending_owner' },
  { label: 'Active', value: 'active' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Archived', value: 'archived' },
];

export function BusinessesDirectoryView({
  businesses,
  search,
  status,
  page,
  limit,
  totalCount,
}: BusinessesDirectoryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [searchValue, setSearchValue] = useState(search);
  const [prevSearch, setPrevSearch] = useState(search);
  const [createOpen, setCreateOpen] = useState(false);

  if (search !== prevSearch) {
    setPrevSearch(search);
    setSearchValue(search);
  }

  const updateQuery = (next: {
    search?: string;
    status?: BusinessStatus | '';
    page?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    const resolvedSearch =
      next.search !== undefined ? next.search.trim() : search.trim();
    const resolvedStatus =
      next.status !== undefined ? next.status : (status ?? '');
    const resolvedPage = next.page ?? page;
    const resolvedLimit = next.limit ?? limit;

    if (resolvedSearch) {
      params.set('search', resolvedSearch);
    }
    if (resolvedStatus) {
      params.set('status', resolvedStatus);
    }
    if (resolvedPage > 1) {
      params.set('page', String(resolvedPage));
    }
    if (resolvedLimit !== 25) {
      params.set('limit', String(resolvedLimit));
    }

    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `/businesses?${qs}` : '/businesses');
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
  const showingTo = Math.min(offset + businesses.length, totalCount);
  const hasFilters = Boolean(search.trim() || status);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Businesses Directory
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Search PG businesses, review entitlement state, or create a new
            pending-owner business.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create Business
        </Button>
      </div>

      {/* Filters & Search */}
      <Surface className="p-4">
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
              placeholder="Search business, legal name, owner, property, or city..."
              aria-label="Search businesses"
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
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter by business status"
              className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1"
            >
              {STATUS_FILTERS.map((item) => {
                const active = (status ?? '') === item.value;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      updateQuery({ status: item.value, page: 1 })
                    }
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-[#0F5C63] border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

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
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus-visible:outline-2 focus-visible:outline-[#0F5C63]"
            >
              <option value="25">25 / page</option>
              <option value="50">50 / page</option>
              <option value="100">100 / page</option>
            </select>
          </div>
        </div>
      </Surface>

      {/* Results Table */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <p className="text-xs font-medium text-slate-600">
            {isPending
              ? 'Updating directory...'
              : `${formatCountIN(totalCount)} matching ${totalCount === 1 ? 'business' : 'businesses'}`}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchValue('');
                updateQuery({ search: '', status: '', page: 1 });
              }}
              className="text-xs font-medium text-[#0F5C63] hover:text-[#0C4A50] cursor-pointer"
            >
              Reset filters
            </button>
          ) : null}
        </div>

        {businesses.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              {hasFilters
                ? 'No businesses match your current filters'
                : 'No businesses registered yet'}
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">
              {hasFilters
                ? 'Try clearing your search term or switching the status filter.'
                : 'Create a business with a pending owner onboarding record to begin onboarding PG operators.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchValue('');
                    updateQuery({ search: '', status: '', page: 1 });
                  }}
                >
                  Clear Filters
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create First Business
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Business</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Owner / Onboarding</th>
                  <th className="px-4 py-3 text-right">Properties</th>
                  <th className="px-4 py-3">Subscription &amp; Entitlement</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {businesses.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="px-5 py-3.5 align-top">
                      <Link
                        href={`/businesses/${row.id}`}
                        className="font-semibold text-slate-900 hover:text-[#0F5C63]"
                      >
                        {row.name}
                      </Link>
                      {row.legal_name ? (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {row.legal_name}
                        </p>
                      ) : null}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <BusinessStatusTag status={row.status} />
                        <OnboardingStatusTag status={row.onboarding_status} />
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {row.owner_user_id ? (
                        <div>
                          <p className="font-medium text-slate-900">
                            {row.owner_full_name ?? 'Verified Owner'}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {row.claimed_at
                              ? `Claimed ${formatDateIST(row.claimed_at)}`
                              : 'Owner linked'}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-xs font-medium text-slate-700">
                            No verified owner yet
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {row.pending_registration_status
                              ? `Registration: ${row.pending_registration_status.replaceAll('_', ' ')}`
                              : 'Awaiting onboarding'}
                          </p>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-right align-top font-mono text-xs tabular-nums text-slate-800">
                      <span className="font-semibold">
                        {formatCountIN(row.active_property_count)}
                      </span>
                      <span className="text-slate-400">
                        {' '}
                        / {formatCountIN(row.property_count)}
                      </span>
                      <p className="mt-0.5 font-sans text-[11px] text-slate-500">
                        active / total
                      </p>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SubscriptionStatusTag
                            status={
                              row.effective_subscription_status ??
                              row.subscription_status
                            }
                          />
                          <AccessPolicyTag policy={row.access_policy} />
                        </div>
                        {row.plan_name || row.plan_code ? (
                          <p className="text-xs text-slate-500">
                            {row.plan_name ?? row.plan_code}
                          </p>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateIST(row.created_at)}
                    </td>

                    <td className="px-5 py-3.5 text-right align-top">
                      <Link
                        href={`/businesses/${row.id}`}
                        className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-col gap-2 border-t border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-xs tabular-nums text-slate-600">
            Showing {formatCountIN(showingFrom)}–{formatCountIN(showingTo)} of{' '}
            {formatCountIN(totalCount)} · Page {page} of {totalPages}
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

      <CreateBusinessModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}
