'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Layers,
  Plus,
} from 'lucide-react';

import {
  BusinessStatusTag,
  SubscriptionStatusTag,
} from '@/components/businesses/StatusHelpers';
import {
  CreateSubscriptionModal,
  UpdateSubscriptionStatusModal,
} from '@/components/subscriptions/SubscriptionActionModals';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusTag, Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateIST, formatINRFromPaise } from '@/lib/format';
import type {
  AdminBusinessListItem,
  SubscriptionListItem,
  SubscriptionPlanItem,
  SubscriptionStatus,
} from '@/types/admin';

interface SubscriptionsDirectoryViewProps {
  subscriptions: SubscriptionListItem[];
  businesses: AdminBusinessListItem[];
  plans: SubscriptionPlanItem[];
  businessId: string;
  invalidBusinessId: boolean;
  status: SubscriptionStatus | null;
  page: number;
  limit: number;
  totalCount: number;
}

const STATUS_OPTIONS: Array<{ label: string; value: SubscriptionStatus | '' }> = [
  { label: 'All Statuses', value: '' },
  { label: 'Active', value: 'active' },
  { label: 'Trial', value: 'trial' },
  { label: 'Pending', value: 'pending' },
  { label: 'Expired', value: 'expired' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Cancelled', value: 'cancelled' },
];

export function SubscriptionsDirectoryView({
  subscriptions,
  businesses,
  plans,
  businessId,
  invalidBusinessId,
  status,
  page,
  limit,
  totalCount,
}: SubscriptionsDirectoryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [businessIdInput, setBusinessIdInput] = useState(businessId);
  const [prevBusinessId, setPrevBusinessId] = useState(businessId);
  const [createOpen, setCreateOpen] = useState(false);
  const [statusTarget, setStatusTarget] =
    useState<SubscriptionListItem | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  if (businessId !== prevBusinessId) {
    setPrevBusinessId(businessId);
    setBusinessIdInput(businessId);
  }

  const updateQuery = (next: {
    businessId?: string;
    status?: SubscriptionStatus | '';
    page?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    const resolvedBiz =
      next.businessId !== undefined ? next.businessId.trim() : businessId.trim();
    const resolvedStatus =
      next.status !== undefined ? next.status : (status ?? '');
    const resolvedPage = next.page ?? page;
    const resolvedLimit = next.limit ?? limit;

    if (resolvedBiz) {
      params.set('businessId', resolvedBiz);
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
      router.replace(qs ? `/subscriptions?${qs}` : '/subscriptions');
    });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const offset = (page - 1) * limit;
  const showingFrom = totalCount === 0 ? 0 : offset + 1;
  const showingTo = Math.min(offset + subscriptions.length, totalCount);
  const hasFilters = Boolean(businessId.trim() || status || invalidBusinessId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Subscriptions
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage business service periods, complimentary trials, and clock
            expiration separate from payment receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href="/subscription-plans">
            <Button type="button" variant="outline" size="sm">
              View Plans
            </Button>
          </Link>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Subscription
          </Button>
        </div>
      </div>

      {/* Model boundary notice */}
      <Surface className="p-4">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            Stored subscription <span className="font-mono">status</span> is
            distinct from <span className="font-mono">effective_status</span>{' '}
            and backend entitlement: clock-expired Active/Trial records report{' '}
            <strong>Expired</strong> effective status (Read-Only Grace), and
            suspended or archived businesses override access to{' '}
            <strong>Blocked</strong>.
          </p>
        </div>
      </Surface>

      {invalidBusinessId ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#DC2626]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            The provided business filter parameter was not a valid UUID and was
            ignored.
          </span>
        </div>
      ) : null}

      {feedbackMessage ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#16A34A]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {feedbackMessage}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-slate-600 hover:text-slate-900"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Filters */}
      <Surface className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              updateQuery({ businessId: businessIdInput, page: 1 });
            }}
            className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center"
          >
            {businesses.length > 0 ? (
              <select
                aria-label="Filter by business"
                value={
                  businesses.some((b) => b.id === businessId) ? businessId : ''
                }
                onChange={(event) =>
                  updateQuery({ businessId: event.target.value, page: 1 })
                }
                disabled={isPending}
                className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none sm:max-w-[260px]"
              >
                <option value="">All Businesses</option>
                {businesses.map((biz) => (
                  <option key={biz.id} value={biz.id}>
                    {biz.name}
                  </option>
                ))}
              </select>
            ) : null}

            <div className="flex flex-1 items-center gap-2 max-w-md">
              <Input
                type="text"
                value={businessIdInput}
                onChange={(event) => setBusinessIdInput(event.target.value)}
                placeholder="Or filter by Business UUID…"
                aria-label="Filter by Business UUID"
                className="font-mono text-xs"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={isPending}
              >
                Apply
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by subscription status"
              value={status ?? ''}
              onChange={(event) =>
                updateQuery({
                  status: event.target.value as SubscriptionStatus | '',
                  page: 1,
                })
              }
              disabled={isPending}
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Rows per page"
              value={limit}
              onChange={(event) =>
                updateQuery({
                  limit: Number(event.target.value),
                  page: 1,
                })
              }
              disabled={isPending}
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none tabular-nums"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>

            {hasFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBusinessIdInput('');
                  updateQuery({ businessId: '', status: '', page: 1 });
                }}
                disabled={isPending}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>
      </Surface>

      {/* Table */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <p className="text-xs font-medium text-slate-600 tabular-nums">
            {totalCount === 0
              ? 'No matching subscriptions'
              : `Showing ${formatCountIN(showingFrom)}–${formatCountIN(showingTo)} of ${formatCountIN(totalCount)} subscriptions`}
          </p>
          {isPending ? (
            <span className="text-xs text-slate-500">Updating…</span>
          ) : null}
        </div>

        {subscriptions.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Layers
              className="mx-auto h-8 w-8 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-slate-900">
              {hasFilters
                ? 'No subscriptions match these filters'
                : 'No subscriptions recorded yet'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {hasFilters
                ? 'Clear the business or status filter to view all subscriptions.'
                : 'Create a pending subscription or grant a complimentary trial to get started.'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBusinessIdInput('');
                    updateQuery({ businessId: '', status: '', page: 1 });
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
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create Subscription
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Business</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Stored Status</th>
                  <th className="px-4 py-3">Effective State</th>
                  <th className="px-4 py-3">Service Period</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {subscriptions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 align-top">
                      <Link
                        href={`/businesses/${sub.business_id}`}
                        className="font-medium text-slate-900 hover:text-[#0F5C63]"
                      >
                        {sub.business_name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <BusinessStatusTag status={sub.business_status} />
                        {sub.property_name ? (
                          <span className="text-[11px] text-slate-500">
                            · {sub.property_name}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <p className="font-medium text-slate-900">
                        {sub.plan_name}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                        {sub.plan_code} · {formatINRFromPaise(sub.price_paise)}
                      </p>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <SubscriptionStatusTag status={sub.status} />
                        {sub.is_complimentary_trial ? (
                          <StatusTag tone="neutral">Complimentary</StatusTag>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <SubscriptionStatusTag status={sub.effective_status} />
                        {sub.is_effectively_expired &&
                        sub.status !== 'expired' ? (
                          <span className="text-[11px] text-[#B45309]">
                            Clock expired (Read-Only Grace)
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600">
                      <p>
                        {formatDateIST(sub.start_date)} →{' '}
                        {formatDateIST(sub.end_date)}
                      </p>
                      {sub.trial_ends_at ? (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Trial ends: {formatDateIST(sub.trial_ends_at)}
                        </p>
                      ) : null}
                    </td>

                    <td className="px-5 py-3.5 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {sub.status !== 'cancelled' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setStatusTarget(sub)}
                          >
                            Update Status
                          </Button>
                        ) : null}
                        <Link
                          href={`/subscriptions/${sub.id}?businessId=${sub.business_id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0F5C63]"
                        >
                          Details
                          <ExternalLink
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalCount > 0 ? (
          <div className="flex flex-col gap-2 border-t border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500 tabular-nums">
              Page {formatCountIN(page)} of {formatCountIN(totalPages)}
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
        ) : null}
      </Surface>

      <CreateSubscriptionModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        businesses={businesses}
        plans={plans}
        defaultBusinessId={businessId || null}
        onSuccess={(message) => setFeedbackMessage(message)}
      />

      {statusTarget ? (
        <UpdateSubscriptionStatusModal
          open={true}
          onClose={() => setStatusTarget(null)}
          subscription={statusTarget}
          onSuccess={(message) => setFeedbackMessage(message)}
        />
      ) : null}
    </div>
  );
}
