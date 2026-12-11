'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';

import {
  cancelPendingOwnerAction,
  markOwnerOnboardingSentAction,
} from '@/app/actions/businesses';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import type { OnboardingChannel } from '@/types/admin';

const CHANNEL_OPTIONS: Array<{ value: OnboardingChannel; label: string }> = [
  { value: 'whatsapp_link', label: 'WhatsApp Link (sent manually)' },
  { value: 'sms_link', label: 'SMS Link (sent manually)' },
  { value: 'email', label: 'Email (sent manually)' },
  { value: 'in_person', label: 'In Person' },
  { value: 'manual', label: 'Other Manual Outreach' },
];

interface MarkOnboardingSentModalProps {
  open: boolean;
  onClose: () => void;
  registrationId: string;
  businessId: string;
  businessName: string;
  pendingPhone: string;
  onSuccess?: (message: string) => void;
}

export function MarkOnboardingSentModal({
  open,
  onClose,
  registrationId,
  businessId,
  businessName,
  pendingPhone,
  onSuccess,
}: MarkOnboardingSentModalProps) {
  const router = useRouter();
  const [channel, setChannel] = useState<OnboardingChannel>('whatsapp_link');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleConfirm = () => {
    setError(null);
    startTransition(async () => {
      const result = await markOwnerOnboardingSentAction({
        registrationId,
        channel,
        businessId,
      });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      router.refresh();
      onSuccess?.(result.message);
      onClose();
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={isPending}
      title="Record Onboarding Outreach Sent"
      description={`Business: ${businessName} · Phone: ${pendingPhone}`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
            aria-hidden="true"
          />
          <p>
            This updates administrative tracking only from{' '}
            <span className="font-mono">pending_verification</span> to{' '}
            <span className="font-mono">onboarding_sent</span>. The portal does
            not dispatch automated SMS or WhatsApp messages, and this does not
            verify the owner’s phone number.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="onboarding-channel-select">Outreach Channel</Label>
          <select
            id="onboarding-channel-select"
            value={channel}
            disabled={isPending}
            onChange={(event) =>
              setChannel(event.target.value as OnboardingChannel)
            }
            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-[#0F5C63]"
          >
            {CHANNEL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="button" disabled={isPending} onClick={handleConfirm}>
            {isPending ? 'Saving...' : 'Mark Onboarding Sent'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

interface CancelRegistrationModalProps {
  open: boolean;
  onClose: () => void;
  registrationId: string;
  businessId: string;
  businessName: string;
  pendingPhone: string;
  onSuccess?: (message: string) => void;
}

export function CancelRegistrationModal({
  open,
  onClose,
  registrationId,
  businessId,
  businessName,
  pendingPhone,
  onSuccess,
}: CancelRegistrationModalProps) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleClose = () => {
    if (isPending) return;
    setReason('');
    setAcknowledged(false);
    setError(null);
    onClose();
  };

  const handleConfirm = () => {
    if (!acknowledged) {
      setError('Confirm that you want to cancel this pending registration.');
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await cancelPendingOwnerAction({
        registrationId,
        reason,
        confirmed: true,
        businessId,
      });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setReason('');
      setAcknowledged(false);
      router.refresh();
      onSuccess?.(result.message);
      onClose();
    });
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      title="Cancel Pending Owner Registration"
      description={`Business: ${businessName} · Phone: ${pendingPhone}`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-slate-800">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-semibold text-[#D97706]">
              What happens upon cancellation
            </p>
            <p>
              This marks the pending registration as{' '}
              <span className="font-mono">cancelled</span> (a terminal status).
              If the linked business has not yet been claimed by a verified
              owner, the business will be archived with onboarding status{' '}
              <span className="font-mono">cancelled</span>. Existing properties,
              tenants, or Auth users are never deleted.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cancel-reg-reason">
            Cancellation Reason (Optional)
          </Label>
          <textarea
            id="cancel-reg-reason"
            rows={2}
            maxLength={500}
            value={reason}
            disabled={isPending}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g., Incorrect mobile number entered or duplicate onboarding request"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#0F5C63] disabled:bg-slate-50"
          />
        </div>

        <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={acknowledged}
            disabled={isPending}
            onChange={(event) => setAcknowledged(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#DC2626]"
          />
          <span>
            I confirm I want to permanently cancel this pending owner
            registration.
          </span>
        </label>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={handleClose}
          >
            Keep Registration
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending || !acknowledged}
            onClick={handleConfirm}
          >
            {isPending ? 'Cancelling...' : 'Confirm Cancellation'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
