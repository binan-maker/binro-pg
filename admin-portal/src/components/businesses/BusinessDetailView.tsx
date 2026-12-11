'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Layers,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';

import {
  AddPropertyModal,
  UpdateBusinessStatusModal,
} from '@/components/businesses/BusinessActionModals';
import {
  AccessPolicyTag,
  BusinessStatusTag,
  OnboardingStatusTag,
  SubscriptionStatusTag,
  formatOnboardingChannel,
} from '@/components/businesses/StatusHelpers';
import {
  CancelRegistrationModal,
  MarkOnboardingSentModal,
} from '@/components/onboarding/OnboardingActionModals';
import { Button } from '@/components/ui/button';
import { StatusTag, Surface } from '@/components/ui/surface';
import {
  formatCountIN,
  formatDateIST,
  formatDateTimeIST,
  formatINRFromPaise,
} from '@/lib/format';
import type { AdminBusinessDetail } from '@/types/admin';

interface BusinessDetailViewProps {
  detail: AdminBusinessDetail;
}

export function BusinessDetailView({ detail }: BusinessDetailViewProps) {
  const { business, owner, entitlement, properties, pending_registrations, latest_subscription } =
    detail;

  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [addPropertyOpen, setAddPropertyOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [markSentTarget, setMarkSentTarget] = useState<{
    id: string;
    phone: string;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    id: string;
    phone: string;
  } | null>(null);

  const hasVerifiedOwner = Boolean(business.owner_user_id && owner);

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            href="/businesses"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0F5C63]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Businesses
          </Link>

          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {business.name}
            </h1>
            <BusinessStatusTag status={business.status} />
            <OnboardingStatusTag status={business.onboarding_status} />
          </div>

          <p className="mt-1 font-mono text-xs text-slate-500">
            ID: {business.id}
            {business.legal_name ? ` · Legal: ${business.legal_name}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {business.status !== 'archived' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddPropertyOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Property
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
            className="text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Identity, Owner Verification, and Entitlement Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Business Identity */}
        <Surface className="p-5">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Building2 className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Business Identity
            </h2>
          </div>
          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Business Status</dt>
              <dd>
                <BusinessStatusTag status={business.status} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Onboarding State</dt>
              <dd>
                <OnboardingStatusTag status={business.onboarding_status} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Legal Name</dt>
              <dd className="text-right font-medium text-slate-900">
                {business.legal_name ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Created</dt>
              <dd className="font-mono tabular-nums text-slate-700">
                {formatDateTimeIST(business.created_at)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Claimed</dt>
              <dd className="font-mono tabular-nums text-slate-700">
                {formatDateTimeIST(business.claimed_at)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Last Updated</dt>
              <dd className="font-mono tabular-nums text-slate-700">
                {formatDateTimeIST(business.updated_at)}
              </dd>
            </div>
          </dl>
        </Surface>

        {/* Owner Account & Verification State */}
        <Surface className="p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Owner Verification State
              </h2>
            </div>
            <StatusTag tone={hasVerifiedOwner ? 'success' : 'warning'}>
              {hasVerifiedOwner ? 'Verified Account' : 'Unclaimed'}
            </StatusTag>
          </div>

          {hasVerifiedOwner && owner ? (
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Owner Name</dt>
                <dd className="font-medium text-slate-900">
                  {owner.full_name ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Verified Mobile</dt>
                <dd className="font-mono text-slate-900">
                  {owner.phone_e164 ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Auth User ID</dt>
                <dd className="font-mono text-[11px] text-slate-600 break-all text-right">
                  {owner.user_id}
                </dd>
              </div>
              <p className="border-t border-slate-200 pt-2.5 text-[11px] leading-relaxed text-slate-500">
                Verified via Supabase Auth mobile OTP and linked as the
                business owner.
              </p>
            </dl>
          ) : (
            <div className="mt-4 space-y-2 text-xs leading-relaxed text-slate-600">
              <p className="font-medium text-slate-900">
                No verified Supabase Auth owner linked
              </p>
              <p>
                This business is currently unclaimed. Pending owner entries
                below are administrative onboarding records only—they do not
                represent an authenticated owner account until the owner
                completes OTP verification and claims the business.
              </p>
            </div>
          )}
        </Surface>

        {/* Entitlement & Latest Subscription */}
        <Surface className="p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Entitlement &amp; Subscription
              </h2>
            </div>
            <AccessPolicyTag policy={entitlement.access_policy} />
          </div>

          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Effective Status</dt>
              <dd>
                <SubscriptionStatusTag status={entitlement.effective_status} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Mobile Capabilities</dt>
              <dd className="font-mono text-slate-800">
                read: {entitlement.can_read ? 'yes' : 'no'} · write:{' '}
                {entitlement.can_write ? 'yes' : 'no'}
              </dd>
            </div>

            {latest_subscription ? (
              <>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-2.5">
                  <dt className="text-slate-500">Plan</dt>
                  <dd className="font-medium text-slate-900 text-right">
                    {latest_subscription.plan_name} (
                    <span className="font-mono text-[11px]">
                      {latest_subscription.plan_code}
                    </span>
                    )
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Plan Price</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {formatINRFromPaise(latest_subscription.price_paise)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Stored Sub Status</dt>
                  <dd>
                    <SubscriptionStatusTag status={latest_subscription.status} />
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Term Dates</dt>
                  <dd className="font-mono tabular-nums text-slate-700">
                    {formatDateIST(latest_subscription.start_date)} →{' '}
                    {formatDateIST(latest_subscription.end_date)}
                  </dd>
                </div>
                {latest_subscription.trial_ends_at ? (
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Trial Ends</dt>
                    <dd className="font-mono tabular-nums text-slate-700">
                      {formatDateTimeIST(latest_subscription.trial_ends_at)}
                    </dd>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="border-t border-slate-200 pt-2.5 text-slate-500">
                No subscription record attached to this business yet.
              </p>
            )}
          </dl>
        </Surface>
      </div>

      {/* Properties Section */}
      <Surface>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Linked Properties ({formatCountIN(properties.length)})
            </h2>
          </div>
          {business.status !== 'archived' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAddPropertyOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Property
            </Button>
          ) : null}
        </div>

        {properties.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No properties are linked to this business yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Property</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Active Wardens</th>
                  <th className="px-5 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {properties.map((prop) => (
                  <tr key={prop.id}>
                    <td className="px-5 py-3.5 align-top">
                      <p className="font-medium text-slate-900">{prop.name}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {prop.timezone ?? 'Asia/Kolkata'} ·{' '}
                        {prop.currency_code ?? 'INR'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top text-xs text-slate-700">
                      <p>
                        {[prop.address_line, prop.locality]
                          .filter(Boolean)
                          .join(', ') || '—'}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {[prop.city, prop.state, prop.postal_code]
                          .filter(Boolean)
                          .join(', ') || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <StatusTag
                        tone={prop.status === 'active' ? 'success' : 'neutral'}
                      >
                        {prop.status}
                      </StatusTag>
                    </td>
                    <td className="px-4 py-3.5 text-right align-top font-mono text-xs tabular-nums text-slate-800">
                      {formatCountIN(prop.active_warden_count)}
                    </td>
                    <td className="px-5 py-3.5 align-top font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateIST(prop.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <span>
            Admin warden assignment is deferred until an authorized warden
            directory lookup RPC is available in the database API.
          </span>
        </div>
      </Surface>

      {/* Pending / Historical Onboarding Records */}
      <Surface>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Owner Onboarding Records ({formatCountIN(pending_registrations.length)})
          </h2>
          <Link
            href="/pending-owners"
            className="text-xs font-medium text-[#0F5C63] hover:text-[#0C4A50]"
          >
            All Pending Owners
          </Link>
        </div>

        {pending_registrations.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-600">
            No administrative pending owner registrations recorded for this
            business (for example, the business may have been created directly
            through mobile owner self-onboarding).
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pending_registrations.map((reg) => {
              const canMarkSent = reg.status === 'pending_verification';
              const canCancel =
                reg.status === 'pending_verification' ||
                reg.status === 'onboarding_sent' ||
                reg.status === 'verified';

              return (
                <div
                  key={reg.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <OnboardingStatusTag status={reg.status} />
                      <span className="font-mono font-semibold text-slate-900">
                        {reg.pending_phone_e164}
                      </span>
                      {reg.pending_owner_name ? (
                        <span className="text-slate-700">
                          · {reg.pending_owner_name}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-500">
                      <span>Created: {formatDateTimeIST(reg.created_at)}</span>
                      {reg.onboarding_sent_at ? (
                        <span>
                          Outreach sent ({formatOnboardingChannel(reg.onboarding_channel)}):{' '}
                          {formatDateTimeIST(reg.onboarding_sent_at)}
                        </span>
                      ) : null}
                      {reg.verified_at ? (
                        <span>
                          Verified: {formatDateTimeIST(reg.verified_at)}
                        </span>
                      ) : null}
                      {reg.accepted_at ? (
                        <span>
                          Accepted: {formatDateTimeIST(reg.accepted_at)}
                        </span>
                      ) : null}
                      {reg.cancelled_at ? (
                        <span>
                          Cancelled: {formatDateTimeIST(reg.cancelled_at)}
                        </span>
                      ) : null}
                    </div>

                    {reg.rejection_or_cancel_reason ? (
                      <p className="text-slate-700">
                        Reason: {reg.rejection_or_cancel_reason}
                      </p>
                    ) : null}
                    {reg.notes ? (
                      <p className="text-slate-600">Notes: {reg.notes}</p>
                    ) : null}
                  </div>

                  {canMarkSent || canCancel ? (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canMarkSent ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setMarkSentTarget({
                              id: reg.id,
                              phone: reg.pending_phone_e164,
                            })
                          }
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          Mark Sent
                        </Button>
                      ) : null}
                      {canCancel ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setCancelTarget({
                              id: reg.id,
                              phone: reg.pending_phone_e164,
                            })
                          }
                          className="text-[#DC2626] border-red-200 hover:bg-red-50"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Cancel
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Surface>

      {/* Modals */}
      <AddPropertyModal
        open={addPropertyOpen}
        onClose={() => setAddPropertyOpen(false)}
        businessId={business.id}
        businessName={business.name}
        hasVerifiedOwner={hasVerifiedOwner}
        onSuccess={(msg) => setFeedbackMessage(msg)}
      />

      <UpdateBusinessStatusModal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        businessId={business.id}
        businessName={business.name}
        currentStatus={business.status}
        hasVerifiedOwner={hasVerifiedOwner}
        onSuccess={(msg) => setFeedbackMessage(msg)}
      />

      {markSentTarget ? (
        <MarkOnboardingSentModal
          open
          onClose={() => setMarkSentTarget(null)}
          registrationId={markSentTarget.id}
          businessId={business.id}
          businessName={business.name}
          pendingPhone={markSentTarget.phone}
          onSuccess={(msg) => setFeedbackMessage(msg)}
        />
      ) : null}

      {cancelTarget ? (
        <CancelRegistrationModal
          open
          onClose={() => setCancelTarget(null)}
          registrationId={cancelTarget.id}
          businessId={business.id}
          businessName={business.name}
          pendingPhone={cancelTarget.phone}
          onSuccess={(msg) => setFeedbackMessage(msg)}
        />
      ) : null}
    </div>
  );
}
