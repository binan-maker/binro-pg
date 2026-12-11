'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Info,
  Plus,
  Search,
  Send,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';

import { CreateBusinessModal } from '@/components/businesses/CreateBusinessModal';
import {
  BusinessStatusTag,
  OnboardingStatusTag,
  formatOnboardingChannel,
} from '@/components/businesses/StatusHelpers';
import {
  CancelRegistrationModal,
  MarkOnboardingSentModal,
} from '@/components/onboarding/OnboardingActionModals';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Surface } from '@/components/ui/surface';
import {
  formatCountIN,
  formatDateIST,
  formatDateTimeIST,
} from '@/lib/format';
import type { PendingOwnerRegistrationItem } from '@/types/admin';

type PendingStatusFilter =
  | ''
  | 'pending_verification'
  | 'onboarding_sent'
  | 'verified'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

const STATUS_FILTERS: Array<{ label: string; value: PendingStatusFilter }> = [
  { label: 'All', value: '' },
  { label: 'Pending Verification', value: 'pending_verification' },
  { label: 'Onboarding Sent', value: 'onboarding_sent' },
  { label: 'Verified (Unclaimed)', value: 'verified' },
  { label: 'Accepted', value: 'accepted' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Cancelled', value: 'cancelled' },
];

interface PendingOwnersViewProps {
  registrations: PendingOwnerRegistrationItem[];
  search: string;
  status: Exclude<PendingStatusFilter, ''> | null;
  page: number;
  limit: number;
  totalCount: number;
}

export function PendingOwnersView({
  registrations,
  search,
  status,
  page,
  limit,
  totalCount,
}: PendingOwnersViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [searchValue, setSearchValue] = useState(search);
  const [prevSearch, setPrevSearch] = useState(search);
  const [createOpen, setCreateOpen] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] =
    useState<PendingOwnerRegistrationItem | null>(null);
  const [markSentTarget, setMarkSentTarget] =
    useState<PendingOwnerRegistrationItem | null>(null);
  const [cancelTarget, setCancelTarget] =
    useState<PendingOwnerRegistrationItem | null>(null);

  if (search !== prevSearch) {
    setPrevSearch(search);
    setSearchValue(search);
  }

  const updateQuery = (next: {
    search?: string;
    status?: PendingStatusFilter;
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
      router.replace(qs ? `/pending-owners?${qs}` : '/pending-owners');
    });
  };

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
  const showingTo = Math.min(offset + registrations.length, totalCount);
  const hasFilters = Boolean(search.trim() || status);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Pending Owner Onboarding
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Track administrative owner onboarding records, manual outreach
            status, and cancellations.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Business &amp; Owner
        </Button>
      </div>

      {/* Verification Distinction Notice */}
      <Surface className="p-4">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            Pending owner registrations are administrative pre-registration
            records visible only to verified platform administrators. They do{' '}
            <span className="font-semibold text-slate-900">not</span>{' '}
            represent a verified Supabase Auth user account until the owner signs
            in with mobile OTP and accepts ownership. Marking onboarding sent
            tracks manual outreach only—no automated SMS or WhatsApp messages
            are sent.
          </p>
        </div>
      </Surface>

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
            className="text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Search & Status Filters */}
      <Surface className="p-4 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
              placeholder="Search business name, owner name, or +91 mobile..."
              aria-label="Search pending owner registrations"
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

        <div
          role="group"
          aria-label="Filter by registration status"
          className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1"
        >
          {STATUS_FILTERS.map((item) => {
            const active = (status ?? '') === item.value;
            return (
              <button
                key={item.label}
                type="button"
                disabled={isPending}
                onClick={() => updateQuery({ status: item.value, page: 1 })}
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
      </Surface>

      {/* Registrations Table */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <p className="text-xs font-medium text-slate-600">
            {isPending
              ? 'Updating registrations...'
              : `${formatCountIN(totalCount)} matching ${totalCount === 1 ? 'registration' : 'registrations'}`}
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

        {registrations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              {hasFilters
                ? 'No onboarding records match your current filters'
                : 'No pending owner registrations yet'}
            </h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">
              {hasFilters
                ? 'Adjust your search term or status filter to view other registrations.'
                : 'Create a business with a pending owner to track onboarding verification and outreach.'}
            </p>
            <div className="mt-4">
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
                  Create Business &amp; Owner
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Pending Owner Contact</th>
                  <th className="px-4 py-3">Business &amp; Property</th>
                  <th className="px-4 py-3">Registration Status</th>
                  <th className="px-4 py-3">Outreach / Claim</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {registrations.map((row) => {
                  const canMarkSent = row.status === 'pending_verification';
                  const canCancel =
                    row.status === 'pending_verification' ||
                    row.status === 'onboarding_sent' ||
                    row.status === 'verified';

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-5 py-3.5 align-top">
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {row.pending_phone_e164}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {row.pending_owner_name ?? 'No display name provided'}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/businesses/${row.business_id}`}
                            className="font-semibold text-slate-900 hover:text-[#0F5C63]"
                          >
                            {row.business_name}
                          </Link>
                          <BusinessStatusTag status={row.business_status} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {row.primary_property_name
                            ? `${row.primary_property_name}${row.primary_property_city ? ` · ${row.primary_property_city}` : ''}`
                            : 'No property linked'}
                          {row.property_count > 1
                            ? ` (+${row.property_count - 1} more)`
                            : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <OnboardingStatusTag status={row.status} />
                        {row.claimed_by_user_id ? (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Auth user linked
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-500">
                            No Auth account linked
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-slate-600">
                        {row.onboarding_sent_at ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {formatOnboardingChannel(row.onboarding_channel)}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {formatDateTimeIST(row.onboarding_sent_at)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not sent yet</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateIST(row.created_at)}
                      </td>

                      <td className="px-5 py-3.5 text-right align-top">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailTarget(row)}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Inspect
                          </Button>
                          {canMarkSent ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setMarkSentTarget(row)}
                            >
                              <Send
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              Mark Sent
                            </Button>
                          ) : null}
                          {canCancel ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setCancelTarget(row)}
                              className="border-red-200 text-[#DC2626] hover:bg-red-50"
                            >
                              <XCircle
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              Cancel
                            </Button>
                          ) : null}
                        </div>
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

      {/* Contextual Detail Modal */}
      <Modal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        maxWidthClassName="max-w-xl"
        title="Onboarding Registration Details"
        description={
          detailTarget
            ? `${detailTarget.business_name} · ${detailTarget.pending_phone_e164}`
            : undefined
        }
      >
        {detailTarget ? (
          <div className="space-y-4 text-xs">
            <dl className="space-y-2.5">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Registration ID</dt>
                <dd className="font-mono text-slate-800">{detailTarget.id}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Registration Status</dt>
                <dd>
                  <OnboardingStatusTag status={detailTarget.status} />
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Pending Owner Phone</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {detailTarget.pending_phone_e164}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Pending Owner Name</dt>
                <dd className="text-slate-900">
                  {detailTarget.pending_owner_name ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Auth Account State</dt>
                <dd className="font-mono text-slate-700">
                  {detailTarget.claimed_by_user_id
                    ? `Linked (${detailTarget.claimed_by_user_id})`
                    : 'Not claimed / no verified Auth account'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Outreach Channel</dt>
                <dd className="text-slate-800">
                  {formatOnboardingChannel(detailTarget.onboarding_channel)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Outreach Sent At</dt>
                <dd className="font-mono text-slate-700">
                  {formatDateTimeIST(detailTarget.onboarding_sent_at)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Verified At</dt>
                <dd className="font-mono text-slate-700">
                  {formatDateTimeIST(detailTarget.verified_at)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Accepted At</dt>
                <dd className="font-mono text-slate-700">
                  {formatDateTimeIST(detailTarget.accepted_at)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Rejected / Cancelled At</dt>
                <dd className="font-mono text-slate-700">
                  {formatDateTimeIST(
                    detailTarget.cancelled_at ?? detailTarget.rejected_at,
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Reason</dt>
                <dd className="text-right text-slate-800">
                  {detailTarget.rejection_or_cancel_reason ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Notes</dt>
                <dd className="text-right text-slate-800">
                  {detailTarget.notes ?? '—'}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <Link
                href={`/businesses/${detailTarget.business_id}`}
                onClick={() => setDetailTarget(null)}
                className="font-medium text-[#0F5C63] hover:text-[#0C4A50]"
              >
                Open Business Detail →
              </Link>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDetailTarget(null)}
              >
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <CreateBusinessModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />

      {markSentTarget ? (
        <MarkOnboardingSentModal
          open
          onClose={() => setMarkSentTarget(null)}
          registrationId={markSentTarget.id}
          businessId={markSentTarget.business_id}
          businessName={markSentTarget.business_name}
          pendingPhone={markSentTarget.pending_phone_e164}
          onSuccess={(msg) => setFeedbackMessage(msg)}
        />
      ) : null}

      {cancelTarget ? (
        <CancelRegistrationModal
          open
          onClose={() => setCancelTarget(null)}
          registrationId={cancelTarget.id}
          businessId={cancelTarget.business_id}
          businessName={cancelTarget.business_name}
          pendingPhone={cancelTarget.pending_phone_e164}
          onSuccess={(msg) => setFeedbackMessage(msg)}
        />
      ) : null}
    </div>
  );
}
