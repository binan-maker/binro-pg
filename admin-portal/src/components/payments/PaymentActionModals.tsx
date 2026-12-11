'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { AlertCircle, AlertTriangle, Info, ShieldAlert } from 'lucide-react';

import {
  recordSubscriptionPaymentAction,
  rejectOrReversePaymentAction,
  verifySubscriptionPaymentAction,
} from '@/app/actions/subscriptions';
import {
  PaymentVerificationStatusTag,
  formatPaymentMethod,
} from '@/components/businesses/StatusHelpers';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import {
  formatDateIST,
  formatDateTimeIST,
  formatINRFromPaise,
} from '@/lib/format';
import type {
  MutationActionResult,
  PaymentMethod,
  RecordSubscriptionPaymentResult,
  SubscriptionListItem,
  SubscriptionPaymentListItem,
} from '@/types/admin';

function todayISTIsoDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

interface RecordPaymentModalProps {
  open: boolean;
  onClose: () => void;
  subscriptions: SubscriptionListItem[];
  defaultSubscriptionId?: string | null;
  onSuccess?: (message: string) => void;
}

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank Transfer (NEFT / IMPS / RTGS)' },
  { value: 'razorpay', label: 'Razorpay' },
  { value: 'stripe', label: 'Stripe' },
  { value: 'cash', label: 'Cash' },
  { value: 'other', label: 'Other' },
];

export function RecordPaymentModal({
  open,
  onClose,
  subscriptions,
  defaultSubscriptionId,
  onSuccess,
}: RecordPaymentModalProps) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [subIdInput, setSubIdInput] = useState(
    defaultSubscriptionId ?? subscriptions[0]?.id ?? '',
  );
  const [prevDefaultSubId, setPrevDefaultSubId] = useState(
    defaultSubscriptionId,
  );

  if (defaultSubscriptionId !== prevDefaultSubId) {
    setPrevDefaultSubId(defaultSubscriptionId);
    if (defaultSubscriptionId) {
      setSubIdInput(defaultSubscriptionId);
    }
  }

  const [state, formAction, isPending] = useActionState<
    MutationActionResult<RecordSubscriptionPaymentResult> | null,
    FormData
  >(async (prevState, formData) => {
    const result = await recordSubscriptionPaymentAction(prevState, formData);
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
  const matchedSub = subscriptions.find((s) => s.id === subIdInput);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      maxWidthClassName="max-w-xl"
      title="Record Subscription Payment"
      description="Log a received or reported subscription payment reference for manual verification."
    >
      <form key={formKey} action={formAction} className="space-y-4">
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
          <div className="flex items-start gap-2">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
              aria-hidden="true"
            />
            <p>
              Recording a payment logs an <strong>unverified</strong> entry
              only. It does <strong>not</strong> verify bank receipt and does{' '}
              <strong>not</strong> activate or extend any subscription. Use
              Verify Payment after confirming funds in the BinRo account.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="rec-pay-sub-select">
            Subscription <span className="text-[#DC2626]">*</span>
          </Label>
          {subscriptions.length > 0 ? (
            <select
              id="rec-pay-sub-select"
              value={
                subscriptions.some((s) => s.id === subIdInput) ? subIdInput : ''
              }
              onChange={(event) => {
                if (event.target.value) {
                  setSubIdInput(event.target.value);
                }
              }}
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              <option value="">Select subscription or enter UUID below…</option>
              {subscriptions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.business_name} · {sub.plan_name} ({sub.status})
                </option>
              ))}
            </select>
          ) : null}
          <Input
            id="rec-pay-sub-id"
            name="subscriptionId"
            value={subIdInput}
            onChange={(event) => setSubIdInput(event.target.value)}
            placeholder="Subscription UUID"
            required
            disabled={isPending}
            className="font-mono text-xs"
          />
          {matchedSub ? (
            <p className="text-[11px] text-slate-500 tabular-nums">
              Plan price: {formatINRFromPaise(matchedSub.price_paise)} · Current
              status: {matchedSub.status}
            </p>
          ) : null}
          {fieldErrors.subscriptionId ? (
            <p className="text-xs text-[#DC2626]">
              {fieldErrors.subscriptionId}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-amount">
              Amount (INR ₹) <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="rec-pay-amount"
              name="amountRupees"
              type="text"
              inputMode="decimal"
              required
              defaultValue={
                matchedSub && matchedSub.price_paise > 0
                  ? (matchedSub.price_paise / 100).toFixed(2).replace(/\.00$/, '')
                  : ''
              }
              placeholder="e.g., 999 or 9999.00"
              disabled={isPending}
              className="tabular-nums"
            />
            {fieldErrors.amountPaise ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.amountPaise}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-date">
              Payment Date <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="rec-pay-date"
              name="paymentDate"
              type="date"
              required
              defaultValue={todayISTIsoDate()}
              disabled={isPending}
              className="tabular-nums"
            />
            {fieldErrors.paymentDate ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.paymentDate}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-method">
              Payment Method <span className="text-[#DC2626]">*</span>
            </Label>
            <select
              id="rec-pay-method"
              name="paymentMethod"
              defaultValue="upi"
              required
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              {PAYMENT_METHODS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {fieldErrors.paymentMethod ? (
              <p className="text-xs text-[#DC2626]">
                {fieldErrors.paymentMethod}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-initial-status">
              Initial State <span className="text-[#DC2626]">*</span>
            </Label>
            <select
              id="rec-pay-initial-status"
              name="verificationStatus"
              defaultValue="pending_verification"
              required
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              <option value="pending_verification">Pending Verification</option>
              <option value="recorded">Recorded (Unverified)</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rec-pay-tx-ref">
              Transaction Reference / UTR (optional, enter exact real reference
              only)
            </Label>
            <Input
              id="rec-pay-tx-ref"
              name="transactionReference"
              maxLength={140}
              placeholder="Leave blank if not yet supplied; never fabricate"
              disabled={isPending}
              className="font-mono text-xs"
            />
            {fieldErrors.transactionReference ? (
              <p className="text-xs text-[#DC2626]">
                {fieldErrors.transactionReference}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-provider">Provider (optional)</Label>
            <Input
              id="rec-pay-provider"
              name="provider"
              maxLength={80}
              placeholder="e.g., razorpay, hdfc"
              disabled={isPending}
            />
            {fieldErrors.provider ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.provider}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-pay-provider-ref">
              Provider Payment Ref (optional)
            </Label>
            <Input
              id="rec-pay-provider-ref"
              name="providerPaymentRef"
              maxLength={140}
              placeholder="e.g., pay_..."
              disabled={isPending}
              className="font-mono text-xs"
            />
            {fieldErrors.providerPaymentRef ? (
              <p className="text-xs text-[#DC2626]">
                {fieldErrors.providerPaymentRef}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rec-pay-notes">Internal Notes (optional)</Label>
            <textarea
              id="rec-pay-notes"
              name="notes"
              rows={2}
              maxLength={1000}
              disabled={isPending}
              placeholder="Optional reconciliation notes"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C63] focus:outline-none"
            />
          </div>
        </div>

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
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Recording…' : 'Record Unverified Payment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface VerifyPaymentModalProps {
  open: boolean;
  onClose: () => void;
  payment: SubscriptionPaymentListItem;
  onSuccess?: (message: string) => void;
}

export function VerifyPaymentModal({
  open,
  onClose,
  payment,
  onSuccess,
}: VerifyPaymentModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activateSubscription, setActivateSubscription] = useState(true);
  const [extendFromDate, setExtendFromDate] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = () => {
    if (isPending) return;
    setErrorMsg(null);
    setConfirmed(false);
    setNotes('');
    onClose();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    setErrorMsg(null);

    startTransition(async () => {
      const result = await verifySubscriptionPaymentAction({
        paymentId: payment.id,
        activateSubscription,
        extendFromDate: extendFromDate.trim() || null,
        notes: notes.trim() || null,
        confirmed,
        businessId: payment.business_id,
      });

      if (!result.ok) {
        setErrorMsg(result.message);
        return;
      }

      router.refresh();
      onSuccess?.(result.message);
      setConfirmed(false);
      setNotes('');
      onClose();
    });
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      maxWidthClassName="max-w-lg"
      title="Verify Subscription Payment"
      description={`${payment.business_name} · ${payment.plan_name}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Payment details for review */}
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 tabular-nums text-sm">
              {formatINRFromPaise(payment.amount_paise)}
            </span>
            <PaymentVerificationStatusTag status={payment.verification_status} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-slate-600">
            <div>
              <span className="text-slate-500">Method:</span>{' '}
              <span className="font-medium text-slate-800">
                {formatPaymentMethod(payment.payment_method)}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Date:</span>{' '}
              <span className="font-mono text-slate-800 tabular-nums">
                {formatDateIST(payment.payment_date)}
              </span>
            </div>
            <div className="col-span-2">
              <span className="text-slate-500">Transaction Ref:</span>{' '}
              <span className="font-mono text-slate-800">
                {payment.transaction_reference ?? 'Not provided'}
              </span>
            </div>
            {payment.provider || payment.provider_payment_ref ? (
              <div className="col-span-2">
                <span className="text-slate-500">Provider Ref:</span>{' '}
                <span className="font-mono text-slate-800">
                  {[payment.provider, payment.provider_payment_ref]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            ) : null}
            <div className="col-span-2">
              <span className="text-slate-500">Recorded:</span>{' '}
              <span>
                {formatDateTimeIST(payment.created_at)} (
                {payment.recorded_by_admin_name ?? payment.recorded_by_type})
              </span>
            </div>
          </div>
        </div>

        {/* Mandatory verification warning */}
        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-[#B45309]">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-semibold">
              Verify only after independently confirming that the money has
              been received in the BinRo account.
            </p>
            <p>
              Verification is a manual administrative decision; this portal does
              not automatically verify UPI, Google Pay, bank statements, or
              payment gateway records.
            </p>
          </div>
        </div>

        <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={activateSubscription}
            onChange={(event) => setActivateSubscription(event.target.checked)}
            disabled={isPending}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F5C63] focus:ring-[#0F5C63]"
          />
          <span>
            Activate or extend linked subscription ({payment.subscription_status}
            ) by plan duration upon verification (skips if subscription is
            cancelled).
          </span>
        </label>

        {activateSubscription ? (
          <div className="space-y-1.5">
            <Label htmlFor="verify-extend-from">
              Extend From Date (optional, YYYY-MM-DD)
            </Label>
            <Input
              id="verify-extend-from"
              type="date"
              value={extendFromDate}
              onChange={(event) => setExtendFromDate(event.target.value)}
              disabled={isPending}
              className="tabular-nums"
            />
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="verify-pay-notes">Verification Notes (optional)</Label>
          <textarea
            id="verify-pay-notes"
            rows={2}
            maxLength={500}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            disabled={isPending}
            placeholder="e.g., Confirmed bank statement credit on 10 Dec"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C63] focus:outline-none"
          />
        </div>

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
            I have independently confirmed funds were received in the BinRo
            account and authorize marking this payment verified.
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
          <Button type="submit" disabled={isPending || !confirmed}>
            {isPending ? 'Verifying…' : 'Confirm Payment Verification'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface RejectOrReversePaymentModalProps {
  open: boolean;
  onClose: () => void;
  payment: SubscriptionPaymentListItem;
  mode: 'reject' | 'reverse';
  onSuccess?: (message: string) => void;
}

export function RejectOrReversePaymentModal({
  open,
  onClose,
  payment,
  mode,
  onSuccess,
}: RejectOrReversePaymentModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [targetStatus, setTargetStatus] = useState<
    'rejected' | 'reversed' | 'refunded'
  >(mode === 'reject' ? 'rejected' : 'reversed');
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
    if (isPending) return;
    setErrorMsg(null);

    startTransition(async () => {
      const result = await rejectOrReversePaymentAction({
        paymentId: payment.id,
        newStatus: targetStatus,
        reason,
        confirmed,
        businessId: payment.business_id,
        subscriptionId: payment.subscription_id,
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

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      title={
        mode === 'reject'
          ? 'Reject Unverified Payment'
          : 'Reverse or Refund Verified Payment'
      }
      description={`${payment.business_name} · ${formatINRFromPaise(payment.amount_paise)}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
          <div className="flex items-center justify-between">
            <span>
              Method: <strong>{formatPaymentMethod(payment.payment_method)}</strong>{' '}
              · {formatDateIST(payment.payment_date)}
            </span>
            <PaymentVerificationStatusTag status={payment.verification_status} />
          </div>
          <p className="font-mono text-[11px] text-slate-600">
            Ref: {payment.transaction_reference ?? 'Not provided'}
          </p>
        </div>

        {mode === 'reverse' ? (
          <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-[#DC2626]">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold">
                Payment reversal/refund does NOT automatically modify the
                subscription.
              </p>
              <p>
                Reversing or refunding updates only this payment’s status and
                audit log. Subscription dates and status remain unchanged; if
                access should be suspended or shortened, update the subscription
                separately.
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-600">
            The payment record is preserved permanently in audit history with{' '}
            <strong>Rejected</strong> status (records are never deleted).
          </p>
        )}

        {mode === 'reverse' ? (
          <div className="space-y-1.5">
            <Label htmlFor="pay-reverse-status">Target Payment Status</Label>
            <select
              id="pay-reverse-status"
              value={targetStatus}
              onChange={(event) =>
                setTargetStatus(event.target.value as 'reversed' | 'refunded')
              }
              disabled={isPending}
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5C63] focus:outline-none"
            >
              <option value="reversed">Reversed (chargeback / failed clear)</option>
              <option value="refunded">Refunded (returned to customer)</option>
            </select>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="pay-reject-reason">
            Audit Reason <span className="text-[#DC2626]">*</span>
          </Label>
          <textarea
            id="pay-reject-reason"
            rows={3}
            maxLength={500}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={isPending}
            placeholder={
              mode === 'reject'
                ? 'e.g., UTR reference not found in BinRo bank statement'
                : 'e.g., Duplicate payment refunded via bank transfer'
            }
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5C63] focus:outline-none"
          />
        </div>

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
            I confirm marking this payment as{' '}
            <strong className="font-mono">{targetStatus}</strong> (terminal).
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
            variant="destructive"
            disabled={isPending || !confirmed}
          >
            {isPending
              ? 'Saving…'
              : mode === 'reject'
                ? 'Reject Payment'
                : `Mark as ${targetStatus === 'refunded' ? 'Refunded' : 'Reversed'}`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
