'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';

import {
  createSubscriptionAction,
  updateSubscriptionStatusAction,
} from '@/app/actions/subscriptions';
import { SubscriptionStatusTag } from '@/components/businesses/StatusHelpers';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { formatCountIN, formatDateIST, formatINRFromPaise } from '@/lib/format';
import type {
  AdminBusinessListItem,
  CreateSubscriptionResult,
  MutationActionResult,
  SubscriptionListItem,
  SubscriptionPlanItem,
  SubscriptionStatus,
} from '@/types/admin';

interface CreateSubscriptionModalProps {
  open: boolean;
  onClose: () => void;
  businesses: AdminBusinessListItem[];
  plans: SubscriptionPlanItem[];
  defaultBusinessId?: string | null;
  onSuccess?: (message: string) => void;
}

export function CreateSubscriptionModal({
  open,
  onClose,
  businesses,
  plans,
  defaultBusinessId,
  onSuccess,
}: CreateSubscriptionModalProps) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [mode, setMode] = useState<'trial' | 'pending' | 'active'>('pending');
  const [businessIdInput, setBusinessIdInput] = useState(
    defaultBusinessId ?? businesses[0]?.id ?? '',
  );
  const [prevDefaultBiz, setPrevDefaultBiz] = useState(defaultBusinessId);

  if (defaultBusinessId !== prevDefaultBiz) {
    setPrevDefaultBiz(defaultBusinessId);
    if (defaultBusinessId) {
      setBusinessIdInput(defaultBusinessId);
    }
  }

  const activePlans = plans.filter((p) => p.is_active);
  const defaultPlanCode =
    mode === 'trial'
      ? (activePlans.find((p) => p.code === 'trial_14d')?.code ??
        activePlans[0]?.code ??
        '')
      : (activePlans.find((p) => p.code !== 'trial_14d')?.code ??
        activePlans[0]?.code ??
        '');

  const [state, formAction, isPending] = useActionState<
    MutationActionResult<CreateSubscriptionResult> | null,
    FormData
  >(async (prevState, formData) => {
    const result = await createSubscriptionAction(prevState, formData);
    if (result.ok) {
      router.refresh();
      onSuccess?.(result.message);
      setFormKey((k) => k + 1);
      onClose();
    }
    return result;
  }, null);

  const handleClose = () => {
    if (isPending) return;
    setFormKey((k) => k + 1);
    onClose();
  };

  const fieldErrors = !state?.ok ? (state?.fieldErrors ?? {}) : {};

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      maxWidthClassName="max-w-xl"
      title="Create Business Subscription"
      description="Create a pending subscription for payment verification, grant a documented complimentary trial, or record an explicitly audited active grant."
    >
      <form key={formKey} action={formAction} className="space-y-4">
        <input type="hidden" name="status" value={mode} />
        {mode === 'trial' ? (
          <input type="hidden" name="isComplimentaryTrial" value="true" />
        ) : null}

        <div className="space-y-1.5">
          <Label>Subscription Mode</Label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              {
                value: 'pending' as const,
                title: 'Pending (Paid Flow)',
                desc: 'Awaits payment verification before activating.',
              },
              {
                value: 'trial' as const,
                title: 'Complimentary Trial',
                desc: 'Grants trial access with zero fake payment.',
              },
              {
                value: 'active' as const,
                title: 'Direct Active Override',
                desc: 'Activates immediately (requires audit note).',
              },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                disabled={isPending}
                onClick={() => setMode(option.value)}
                className={`rounded-md border p-2.5 text-left transition-colors ${
                  mode === option.value
                    ? 'border-[#0F5C63] bg-[#EEF6F7] text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-semibold">{option.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
                  {option.desc}
                </p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
          {mode === 'trial' ? (
            <div className="flex items-start gap-2">
              <Info
                className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
                aria-hidden="true"
              />
              <p>
                Complimentary trial creates a{' '}
                <span className="font-mono font-medium">trial</span>{' '}
                subscription flagged{' '}
                <span className="font-mono font-medium">
                  is_complimentary_trial = true
                </span>{' '}
                without creating any fake payment record.
              </p>
            </div>
          ) : mode === 'active' ? (
            <div className="flex items-start gap-2 text-[#B45309]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                For paid subscriptions, create a <strong>Pending</strong>{' '}
                subscription and activate it by verifying a received payment.
                Use direct Active only for audited administrative overrides.
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <Info
                className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
                aria-hidden="true"
              />
              <p>
                A <strong>Pending</strong> subscription does not grant active
                access until a payment is recorded and manually verified (or
                status is explicitly updated). Each business can have only one
                live subscription at a time.
              </p>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="create-sub-business-select">
            Target Business <span className="text-[#DC2626]">*</span>
          </Label>
          {businesses.length > 0 ? (
            <select
              id="create-sub-business-select"
              value={
                businesses.some((b) => b.id === businessIdInput)
                  ? businessIdInput
                  : ''
              }
              onChange={(event) => {
                if (event.target.value) {
                  setBusinessIdInput(event.target.value);
                }
              }}
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              <option value="">Select from directory or enter UUID below…</option>
              {businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name} ({biz.status})
                </option>
              ))}
            </select>
          ) : null}
          <Input
            id="create-sub-business-id"
            name="businessId"
            value={businessIdInput}
            onChange={(event) => setBusinessIdInput(event.target.value)}
            placeholder="Business UUID"
            required
            disabled={isPending}
            className="font-mono text-xs"
          />
          {fieldErrors.businessId ? (
            <p className="text-xs text-[#DC2626]">{fieldErrors.businessId}</p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="create-sub-plan">
              Subscription Plan <span className="text-[#DC2626]">*</span>
            </Label>
            <select
              id="create-sub-plan"
              name="planCode"
              defaultValue={defaultPlanCode}
              required
              disabled={isPending || activePlans.length === 0}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              {activePlans.length === 0 ? (
                <option value="">No active plans available</option>
              ) : (
                activePlans.map((plan) => (
                  <option key={plan.id} value={plan.code}>
                    {plan.name} · {formatINRFromPaise(plan.price_paise)} (
                    {formatCountIN(plan.billing_duration_days)}d)
                  </option>
                ))
              )}
            </select>
            {fieldErrors.planCode ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.planCode}</p>
            ) : null}
          </div>

          {mode === 'trial' ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="create-sub-trial-days">
                Trial Duration (Days, optional override 1–365)
              </Label>
              <Input
                id="create-sub-trial-days"
                name="trialDays"
                type="number"
                min={1}
                max={365}
                step={1}
                placeholder="Uses plan default if left blank"
                disabled={isPending}
                className="tabular-nums"
              />
              {fieldErrors.trialDays ? (
                <p className="text-xs text-[#DC2626]">
                  {fieldErrors.trialDays}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="create-sub-start-date">
              Start Date (optional, YYYY-MM-DD)
            </Label>
            <Input
              id="create-sub-start-date"
              name="startDate"
              type="date"
              disabled={isPending}
              className="tabular-nums"
            />
            {fieldErrors.startDate ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.startDate}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-sub-end-date">
              End Date (optional, YYYY-MM-DD)
            </Label>
            <Input
              id="create-sub-end-date"
              name="endDate"
              type="date"
              disabled={isPending}
              className="tabular-nums"
            />
            {fieldErrors.endDate ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.endDate}</p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="create-sub-notes">
              Administrative Reason / Notes{' '}
              {mode !== 'pending' ? (
                <span className="text-[#DC2626]">*</span>
              ) : null}
            </Label>
            <textarea
              id="create-sub-notes"
              name="notes"
              rows={2}
              maxLength={1000}
              required={mode !== 'pending'}
              disabled={isPending}
              placeholder={
                mode === 'trial'
                  ? 'e.g., Founder-approved 14-day onboarding trial extension'
                  : mode === 'active'
                    ? 'Explain audit basis for direct activation'
                    : 'Optional notes for billing team'
              }
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C63] focus:outline-none"
            />
            {fieldErrors.notes ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.notes}</p>
            ) : null}
          </div>
        </div>

        <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            name="confirmed"
            required
            disabled={isPending}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F5C63] focus:ring-[#0F5C63]"
          />
          <span>
            I confirm this subscription entry is authorized and does not fabricate
            any payment receipt.
          </span>
        </label>
        {fieldErrors.confirmed ? (
          <p className="text-xs text-[#DC2626]">{fieldErrors.confirmed}</p>
        ) : null}

        {state && !state.ok ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{state.message}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isPending || activePlans.length === 0}
          >
            {isPending
              ? 'Creating…'
              : mode === 'trial'
                ? 'Grant Complimentary Trial'
                : 'Create Subscription'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface UpdateSubscriptionStatusModalProps {
  open: boolean;
  onClose: () => void;
  subscription: SubscriptionListItem;
  onSuccess?: (message: string) => void;
}

const SUBSCRIPTION_STATUS_OPTIONS: Array<{
  value: SubscriptionStatus;
  label: string;
}> = [
  { value: 'active', label: 'Active' },
  { value: 'trial', label: 'Trial' },
  { value: 'pending', label: 'Pending' },
  { value: 'expired', label: 'Expired' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'cancelled', label: 'Cancelled (Terminal)' },
];

export function UpdateSubscriptionStatusModal({
  open,
  onClose,
  subscription,
  onSuccess,
}: UpdateSubscriptionStatusModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isTerminalCancelled = subscription.status === 'cancelled';

  const [newStatus, setNewStatus] = useState<SubscriptionStatus>(
    subscription.status === 'suspended' ? 'active' : 'suspended',
  );
  const [endDate, setEndDate] = useState(subscription.end_date ?? '');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = () => {
    if (isPending) return;
    setErrorMsg(null);
    setConfirmed(false);
    setReason('');
    onClose();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      const result = await updateSubscriptionStatusAction({
        subscriptionId: subscription.id,
        newStatus,
        endDate: endDate.trim() || null,
        reason,
        confirmed,
        businessId: subscription.business_id,
      });

      if (!result.ok) {
        setErrorMsg(result.message);
        return;
      }

      router.refresh();
      onSuccess?.(result.message);
      setConfirmed(false);
      setReason('');
      onClose();
    });
  };

  const parentBlocked =
    subscription.business_status === 'suspended' ||
    subscription.business_status === 'archived';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      title="Update Subscription Status"
      description={`${subscription.business_name} · ${subscription.plan_name}`}
    >
      {isTerminalCancelled ? (
        <div className="space-y-4">
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-700">
            This subscription is in terminal <strong>Cancelled</strong> status
            and cannot be reopened by database trigger rules. Create a new
            subscription record if the business resumes service.
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={handleClose}>
              Close
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Stored:</span>
              <SubscriptionStatusTag status={subscription.status} />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Effective:</span>
              <SubscriptionStatusTag status={subscription.effective_status} />
            </div>
            <span className="font-mono text-slate-600 tabular-nums">
              Current End: {formatDateIST(subscription.end_date)}
            </span>
          </div>

          {parentBlocked ? (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#B45309]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                Parent business status is{' '}
                <strong>{subscription.business_status}</strong>. Business-level
                suspension/archival keeps app access{' '}
                <strong>Blocked</strong> even if this subscription is marked
                active.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="sub-target-status">Target Status</Label>
            <select
              id="sub-target-status"
              value={newStatus}
              onChange={(event) =>
                setNewStatus(event.target.value as SubscriptionStatus)
              }
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              {SUBSCRIPTION_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sub-end-date">
              End Date Override (optional, YYYY-MM-DD)
            </Label>
            <Input
              id="sub-end-date"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              disabled={isPending}
              className="tabular-nums"
            />
            <p className="text-[11px] text-slate-500">
              Setting an end date earlier than today on an Active subscription
              triggers clock-based expiry (Read-Only Grace).
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sub-status-reason">
              Audit Reason{' '}
              {['active', 'expired', 'suspended', 'cancelled'].includes(
                newStatus,
              ) ? (
                <span className="text-[#DC2626]">*</span>
              ) : null}
            </Label>
            <textarea
              id="sub-status-reason"
              rows={3}
              maxLength={500}
              required={['active', 'expired', 'suspended', 'cancelled'].includes(
                newStatus,
              )}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={isPending}
              placeholder="Document the reason for this subscription status or date update…"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C63] focus:outline-none"
            />
          </div>

          {newStatus === 'cancelled' || newStatus === 'suspended' ? (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                {newStatus === 'cancelled'
                  ? 'Cancelling a subscription is permanent and terminal; it immediately blocks property access.'
                  : 'Suspending a subscription blocks property read and write access until reactivated.'}
              </p>
            </div>
          ) : null}

          <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              required
              disabled={isPending}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F5C63] focus:ring-[#0F5C63]"
            />
            <span>
              I confirm changing subscription status to{' '}
              <strong className="font-mono">{newStatus}</strong>.
            </span>
          </label>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={newStatus === 'cancelled' ? 'destructive' : 'default'}
              disabled={isPending || !confirmed}
            >
              {isPending ? 'Updating…' : 'Apply Status Update'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
