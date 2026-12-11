'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileClock,
  IndianRupee,
  Layers,
  Plus,
  ShieldCheck,
} from 'lucide-react';

import {
  AccessPolicyTag,
  BusinessStatusTag,
  PaymentVerificationStatusTag,
  SubscriptionStatusTag,
  formatPaymentMethod,
} from '@/components/businesses/StatusHelpers';
import {
  RecordPaymentModal,
  RejectOrReversePaymentModal,
  VerifyPaymentModal,
} from '@/components/payments/PaymentActionModals';
import { UpdateSubscriptionStatusModal } from '@/components/subscriptions/SubscriptionActionModals';
import { Button } from '@/components/ui/button';
import { StatusTag, Surface } from '@/components/ui/surface';
import {
  formatCountIN,
  formatDateIST,
  formatDateTimeIST,
  formatINRFromPaise,
} from '@/lib/format';
import type {
  AdminBusinessDetail,
  PlatformAuditLogItem,
  SubscriptionListItem,
  SubscriptionPaymentListItem,
  SubscriptionPlanItem,
} from '@/types/admin';

interface SubscriptionDetailViewProps {
  subscription: SubscriptionListItem;
  businessDetail: AdminBusinessDetail | null;
  plan: SubscriptionPlanItem | null;
  payments: SubscriptionPaymentListItem[];
  auditLogs: PlatformAuditLogItem[];
}

function summarizeAuditState(state: Record<string, unknown> | null): string {
  if (!state) {
    return '—';
  }
  const entries = Object.entries(state);
  if (entries.length === 0) {
    return '—';
  }
  return entries
    .map(([key, val]) => `${key}: ${val === null ? 'null' : String(val)}`)
    .join(' · ');
}

export function SubscriptionDetailView({
  subscription,
  businessDetail,
  plan,
  payments,
  auditLogs,
}: SubscriptionDetailViewProps) {
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [recordPayOpen, setRecordPayOpen] = useState(false);
  const [verifyTarget, setVerifyTarget] =
    useState<SubscriptionPaymentListItem | null>(null);
  const [rejectReverseTarget, setRejectReverseTarget] = useState<{
    payment: SubscriptionPaymentListItem;
    mode: 'reject' | 'reverse';
  } | null>(null);

  const entitlement = businessDetail?.entitlement ?? null;

  return (
    <div className="space-y-6">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600">
            <Link
              href="/subscriptions"
              className="inline-flex items-center gap-1.5 hover:text-[#0F5C63]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Subscriptions
            </Link>
            <span className="text-slate-300">/</span>
            <Link
              href={`/businesses/${subscription.business_id}`}
              className="hover:text-[#0F5C63]"
            >
              {subscription.business_name}
            </Link>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {subscription.business_name} — {subscription.plan_name}
            </h1>
            <SubscriptionStatusTag status={subscription.status} />
            {subscription.is_complimentary_trial ? (
              <StatusTag tone="neutral">Complimentary Trial</StatusTag>
            ) : null}
          </div>

          <p className="mt-1 font-mono text-xs text-slate-500">
            Subscription ID: {subscription.id}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {subscription.status !== 'cancelled' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRecordPayOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Record Payment
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            onClick={() => setStatusModalOpen(true)}
          >
            Update Status
          </Button>
        </div>
      </div>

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

      {/* Top Grid: Subscription Period vs Authoritative Entitlement */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Surface className="p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Layers
                className="h-4 w-4 text-[#0F5C63]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Subscription &amp; Plan Terms
              </h2>
            </div>
            <SubscriptionStatusTag status={subscription.status} />
          </div>

          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Business</dt>
              <dd className="flex items-center gap-2">
                <Link
                  href={`/businesses/${subscription.business_id}`}
                  className="font-medium text-[#0F5C63] hover:text-[#0C4A50]"
                >
                  {subscription.business_name}
                </Link>
                <BusinessStatusTag status={subscription.business_status} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Plan</dt>
              <dd className="font-medium text-slate-900">
                {subscription.plan_name}{' '}
                <span className="font-mono text-slate-500">
                  ({subscription.plan_code})
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Plan Price / Duration</dt>
              <dd className="font-mono text-slate-900 tabular-nums">
                {formatINRFromPaise(subscription.price_paise)}
                {plan
                  ? ` · ${formatCountIN(plan.billing_duration_days)} days`
                  : ''}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Service Period</dt>
              <dd className="font-mono text-slate-900 tabular-nums">
                {formatDateIST(subscription.start_date)} →{' '}
                {formatDateIST(subscription.end_date)}
              </dd>
            </div>
            {subscription.trial_starts_at || subscription.trial_ends_at ? (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-500">Trial Window</dt>
                <dd className="font-mono text-slate-900 tabular-nums">
                  {formatDateTimeIST(subscription.trial_starts_at)} →{' '}
                  {formatDateTimeIST(subscription.trial_ends_at)}
                </dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Created / Updated</dt>
              <dd className="font-mono text-slate-600 tabular-nums">
                {formatDateIST(subscription.created_at)} ·{' '}
                {formatDateIST(subscription.updated_at)}
              </dd>
            </div>
            {subscription.notes ? (
              <div className="border-t border-slate-200 pt-2.5">
                <dt className="text-slate-500">Notes</dt>
                <dd className="mt-1 text-slate-800">{subscription.notes}</dd>
              </div>
            ) : null}
          </dl>
        </Surface>

        <Surface className="p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className="h-4 w-4 text-[#0F5C63]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-slate-900">
                Backend Entitlement State
              </h2>
            </div>
            <AccessPolicyTag policy={entitlement?.access_policy} />
          </div>

          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Stored Subscription Status</dt>
              <dd>
                <SubscriptionStatusTag status={subscription.status} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Effective Status</dt>
              <dd>
                <SubscriptionStatusTag
                  status={
                    entitlement?.effective_status ??
                    subscription.effective_status
                  }
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Read Access (can_read)</dt>
              <dd className="font-mono font-medium text-slate-900">
                {entitlement ? (entitlement.can_read ? 'Yes' : 'No') : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Write Access (can_write)</dt>
              <dd className="font-mono font-medium text-slate-900">
                {entitlement ? (entitlement.can_write ? 'Yes' : 'No') : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-500">Clock Expired</dt>
              <dd className="font-mono text-slate-900">
                {subscription.is_effectively_expired ? 'Yes' : 'No'}
              </dd>
            </div>
          </dl>

          <p className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
            Access policy is computed authoritatively by PostgreSQL (
            <span className="font-mono">
              app_private.compute_business_entitlement
            </span>
            ). Suspended or archived businesses block app access regardless of
            subscription status.
          </p>
        </Surface>
      </div>

      {/* Payment History */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <IndianRupee
              className="h-4 w-4 text-[#0F5C63]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Subscription Payments ({formatCountIN(payments.length)})
            </h2>
          </div>
          {subscription.status !== 'cancelled' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRecordPayOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Record Payment
            </Button>
          ) : null}
        </div>

        {payments.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No payment records linked to this subscription yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Method &amp; Reference</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Attribution</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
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
                    <tr key={payment.id}>
                      <td className="px-5 py-3 text-right align-top font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatINRFromPaise(payment.amount_paise)}
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        <p className="font-medium text-slate-900">
                          {formatPaymentMethod(payment.payment_method)} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatDateIST(payment.payment_date)}
                          </span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                          {payment.transaction_reference ?? 'No TX reference'}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <PaymentVerificationStatusTag
                          status={payment.verification_status}
                        />
                        {payment.rejection_or_reversal_reason ? (
                          <p className="mt-1 text-[11px] text-[#DC2626]">
                            {payment.rejection_or_reversal_reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 align-top text-xs text-slate-600">
                        <p>
                          Recorded:{' '}
                          {payment.recorded_by_admin_name ??
                            payment.recorded_by_type}{' '}
                          ({formatDateTimeIST(payment.created_at)})
                        </p>
                        {payment.verified_at ? (
                          <p className="mt-0.5 text-[#16A34A]">
                            Verified:{' '}
                            {payment.verified_by_admin_name ?? 'Admin'} (
                            {formatDateTimeIST(payment.verified_at)})
                          </p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-right align-top whitespace-nowrap">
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
      </Surface>

      {/* Immutable Platform Audit History */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileClock
              className="h-4 w-4 text-[#0F5C63]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Subscription &amp; Payment Audit History (
              {formatCountIN(auditLogs.length)})
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Immutable platform log · Read-only
          </span>
        </div>

        {auditLogs.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No audit events matched this subscription or its payments.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5">Timestamp (IST)</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">State Change</th>
                  <th className="px-5 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-3 align-top font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTimeIST(log.created_at)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-mono font-medium text-slate-900">
                        {log.action}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {log.entity_type}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-slate-700">
                      {log.actor_type}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[11px] text-slate-600">
                      {log.previous_state ? (
                        <p>From: {summarizeAuditState(log.previous_state)}</p>
                      ) : null}
                      {log.new_state ? (
                        <p>To: {summarizeAuditState(log.new_state)}</p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 align-top text-slate-700">
                      {log.reason ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      <UpdateSubscriptionStatusModal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        subscription={subscription}
        onSuccess={(message) => setFeedbackMessage(message)}
      />

      <RecordPaymentModal
        open={recordPayOpen}
        onClose={() => setRecordPayOpen(false)}
        subscriptions={[subscription]}
        defaultSubscriptionId={subscription.id}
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
