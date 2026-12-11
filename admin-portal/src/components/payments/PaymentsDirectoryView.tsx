'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  Info,
  Plus,
} from 'lucide-react';

import {
  PaymentVerificationStatusTag,
  SubscriptionStatusTag,
  formatPaymentMethod,
} from '@/components/businesses/StatusHelpers';
import {
  RecordPaymentModal,
  RejectOrReversePaymentModal,
  VerifyPaymentModal,
} from '@/components/payments/PaymentActionModals';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import {
  formatCountIN,
  formatDateIST,
  formatDateTimeIST,
  formatINRFromPaise,
} from '@/lib/format';
import type {
  AdminBusinessListItem,
  PaymentVerificationStatus,
  SubscriptionListItem,
  SubscriptionPaymentListItem,
} from '@/types/admin';

interface PaymentsDirectoryViewProps {
  payments: SubscriptionPaymentListItem[];
  businesses: AdminBusinessListItem[];
  subscriptions: SubscriptionListItem[];
  verificationStatus: PaymentVerificationStatus | null;
  businessId: string;
  subscriptionId: string;
  invalidBusinessId: boolean;
  invalidSubscriptionId: boolean;
  page: number;
  limit: number;
  totalCount: number;
}

const VERIFICATION_STATUS_OPTIONS: Array<{
  label: string;
  value: PaymentVerificationStatus | '';
}> = [
  { label: 'All Verification States', value: '' },
  { label: 'Pending Verification', value: 'pending_verification' },
  { label: 'Recorded (Unverified)', value: 'recorded' },
  { label: 'Verified', value: 'verified' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Reversed', value: 'reversed' },
  { label: 'Refunded', value: 'refunded' },
];

export function PaymentsDirectoryView({
  payments,
  businesses,
  subscriptions,
  verificationStatus,
  businessId,
  subscriptionId,
  invalidBusinessId,
  invalidSubscriptionId,
  page,
  limit,
  totalCount,
}: PaymentsDirectoryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [recordOpen, setRecordOpen] = useState(false);
  const [verifyTarget, setVerifyTarget] =
    useState<SubscriptionPaymentListItem | null>(null);
  const [rejectReverseTarget, setRejectReverseTarget] = useState<{
    payment: SubscriptionPaymentListItem;
    mode: 'reject' | 'reverse';
  } | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const updateQuery = (next: {
    verificationStatus?: PaymentVerificationStatus | '';
    businessId?: string;
    subscriptionId?: string;
    page?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    const resolvedStatus =
      next.verificationStatus !== undefined
        ? next.verificationStatus
        : (verificationStatus ?? '');
    const resolvedBiz =
      next.businessId !== undefined ? next.businessId.trim() : businessId.trim();
    const resolvedSub =
      next.subscriptionId !== undefined
        ? next.subscriptionId.trim()
        : subscriptionId.trim();
    const resolvedPage = next.page ?? page;
    const resolvedLimit = next.limit ?? limit;

    if (resolvedStatus) {
      params.set('verificationStatus', resolvedStatus);
    }
    if (resolvedBiz) {
      params.set('businessId', resolvedBiz);
    }
    if (resolvedSub) {
      params.set('subscriptionId', resolvedSub);
    }
    if (resolvedPage > 1) {
      params.set('page', String(resolvedPage));
    }
    if (resolvedLimit !== 25) {
      params.set('limit', String(resolvedLimit));
    }

    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `/payments?${qs}` : '/payments');
    });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const offset = (page - 1) * limit;
  const showingFrom = totalCount === 0 ? 0 : offset + 1;
  const showingTo = Math.min(offset + payments.length, totalCount);
  const hasFilters = Boolean(
    verificationStatus ||
      businessId ||
      subscriptionId ||
      invalidBusinessId ||
      invalidSubscriptionId,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Subscription Payments
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Review reported payment references, verify funds manually against
            BinRo accounts, and track rejections or reversals.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setRecordOpen(true)}
          className="whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Record Payment
        </Button>
      </div>

      {/* Policy Notice */}
      <Surface className="p-4">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            Payments in <strong>Pending Verification</strong> or{' '}
            <strong>Recorded (Unverified)</strong> do not count as verified
            revenue and never activate a subscription automatically. All
            payment states—including rejected, reversed, and refunded—are
            preserved permanently for audit compliance.
          </p>
        </div>
      </Surface>

      {invalidBusinessId || invalidSubscriptionId ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-[#DC2626]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            An invalid UUID filter parameter was supplied in the URL and ignored.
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
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by verification status"
              value={verificationStatus ?? ''}
              onChange={(event) =>
                updateQuery({
                  verificationStatus: event.target.value as
                    | PaymentVerificationStatus
                    | '',
                  page: 1,
                })
              }
              disabled={isPending}
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              {VERIFICATION_STATUS_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            {businesses.length > 0 ? (
              <select
                aria-label="Filter by business"
                value={
                  businesses.some((b) => b.id === businessId) ? businessId : ''
                }
                onChange={(event) =>
                  updateQuery({
                    businessId: event.target.value,
                    subscriptionId: '',
                    page: 1,
                  })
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
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Rows per page"
              value={limit}
              onChange={(event) =>
                updateQuery({ limit: Number(event.target.value), page: 1 })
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
                onClick={() =>
                  updateQuery({
                    verificationStatus: '',
                    businessId: '',
                    subscriptionId: '',
                    page: 1,
                  })
                }
                disabled={isPending}
              >
                Reset Filters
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
              ? 'No matching payment records'
              : `Showing ${formatCountIN(showingFrom)}–${formatCountIN(showingTo)} of ${formatCountIN(totalCount)} payments`}
          </p>
          {isPending ? (
            <span className="text-xs text-slate-500">Updating…</span>
          ) : null}
        </div>

        {payments.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <IndianRupee
              className="mx-auto h-8 w-8 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-slate-900">
              {hasFilters
                ? 'No subscription payments match these filters'
                : 'No subscription payments recorded yet'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {hasFilters
                ? 'Clear the active filters to inspect all payment records.'
                : 'Payments submitted by owners or recorded by administrators will appear here.'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    updateQuery({
                      verificationStatus: '',
                      businessId: '',
                      subscriptionId: '',
                      page: 1,
                    })
                  }
                >
                  Clear Filters
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setRecordOpen(true)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Record Payment
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Business &amp; Subscription</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Method &amp; Reference</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Attribution &amp; Dates</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {payments.map((payment) => {
                  const canVerifyOrReject =
                    payment.verification_status === 'recorded' ||
                    payment.verification_status === 'pending_verification';
                  const canReverseOrRefund =
                    payment.verification_status === 'verified';

                  return (
                    <tr key={payment.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 align-top">
                        <Link
                          href={`/businesses/${payment.business_id}`}
                          className="font-medium text-slate-900 hover:text-[#0F5C63]"
                        >
                          {payment.business_name}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <Link
                            href={`/subscriptions/${payment.subscription_id}?businessId=${payment.business_id}`}
                            className="text-[#0F5C63] hover:text-[#0C4A50]"
                          >
                            {payment.plan_name}
                          </Link>
                          <SubscriptionStatusTag
                            status={payment.subscription_status}
                          />
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right align-top font-mono text-sm font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatINRFromPaise(payment.amount_paise)}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs">
                        <p className="font-medium text-slate-900">
                          {formatPaymentMethod(payment.payment_method)}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                          {payment.transaction_reference ?? 'No TX reference'}
                        </p>
                        {payment.provider || payment.provider_payment_ref ? (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {[payment.provider, payment.provider_payment_ref]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <PaymentVerificationStatusTag
                          status={payment.verification_status}
                        />
                        {payment.rejection_or_reversal_reason ? (
                          <p className="mt-1 max-w-xs text-[11px] text-[#DC2626]">
                            Reason: {payment.rejection_or_reversal_reason}
                          </p>
                        ) : null}
                        {payment.notes ? (
                          <p className="mt-1 max-w-xs text-[11px] text-slate-500">
                            Note: {payment.notes}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-slate-600 tabular-nums">
                        <p>
                          Paid: <span className="font-mono">{formatDateIST(payment.payment_date)}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Recorded by{' '}
                          {payment.recorded_by_admin_name ??
                            payment.recorded_by_type}{' '}
                          · {formatDateTimeIST(payment.created_at)}
                        </p>
                        {payment.verified_at ? (
                          <p className="mt-0.5 text-[11px] text-[#16A34A]">
                            Verified by{' '}
                            {payment.verified_by_admin_name ?? 'Admin'} ·{' '}
                            {formatDateTimeIST(payment.verified_at)}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-5 py-3.5 text-right align-top whitespace-nowrap">
                        {canVerifyOrReject ? (
                          <div className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setVerifyTarget(payment)}
                            >
                              Verify
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setRejectReverseTarget({
                                  payment,
                                  mode: 'reject',
                                })
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        ) : canReverseOrRefund ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setRejectReverseTarget({
                                payment,
                                mode: 'reverse',
                              })
                            }
                          >
                            Reverse / Refund
                          </Button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Terminal
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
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

      <RecordPaymentModal
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        subscriptions={subscriptions}
        defaultSubscriptionId={subscriptionId || null}
        onSuccess={(message) => setFeedbackMessage(message)}
      />

      {verifyTarget ? (
        <VerifyPaymentModal
          open={true}
          onClose={() => setVerifyTarget(null)}
          payment={verifyTarget}
          onSuccess={(message) => setFeedbackMessage(message)}
        />
      ) : null}

      {rejectReverseTarget ? (
        <RejectOrReversePaymentModal
          open={true}
          onClose={() => setRejectReverseTarget(null)}
          payment={rejectReverseTarget.payment}
          mode={rejectReverseTarget.mode}
          onSuccess={(message) => setFeedbackMessage(message)}
        />
      ) : null}
    </div>
  );
}
