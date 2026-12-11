'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';

import {
  addPropertyToBusinessAction,
  updateBusinessStatusAction,
} from '@/app/actions/businesses';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import type {
  AddPropertyToBusinessResult,
  BusinessStatus,
  MutationActionResult,
} from '@/types/admin';

interface AddPropertyModalProps {
  open: boolean;
  onClose: () => void;
  businessId: string;
  businessName: string;
  hasVerifiedOwner: boolean;
  onSuccess?: (message: string) => void;
}

export function AddPropertyModal({
  open,
  onClose,
  businessId,
  businessName,
  hasVerifiedOwner,
  onSuccess,
}: AddPropertyModalProps) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState<
    MutationActionResult<AddPropertyToBusinessResult> | null,
    FormData
  >(async (prevState, formData) => {
    const result = await addPropertyToBusinessAction(prevState, formData);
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
      title="Add Property to Business"
      description={`Target business: ${businessName}`}
    >
      <form key={formKey} action={formAction} className="space-y-4">
        <input type="hidden" name="businessId" value={businessId} />

        {!hasVerifiedOwner ? (
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            This business is currently awaiting owner claim. The new property
            will remain unowned until the owner completes OTP claim.
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="add-prop-name">
              Property Name <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="add-prop-name"
              name="propertyName"
              required
              maxLength={120}
              disabled={isPending}
              placeholder="Sri Sai Residency - Indiranagar"
            />
            {fieldErrors.propertyName ? (
              <p className="text-xs text-[#DC2626]">
                {fieldErrors.propertyName}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="add-prop-address">
              Address Line <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="add-prop-address"
              name="addressLine"
              required
              maxLength={240}
              disabled={isPending}
              placeholder="22, 12th Main Road"
            />
            {fieldErrors.addressLine ? (
              <p className="text-xs text-[#DC2626]">
                {fieldErrors.addressLine}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="add-prop-locality">Locality (Optional)</Label>
            <Input
              id="add-prop-locality"
              name="locality"
              maxLength={120}
              disabled={isPending}
              placeholder="Indiranagar"
            />
            {fieldErrors.locality ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.locality}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="add-prop-city">
              City <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="add-prop-city"
              name="city"
              required
              maxLength={120}
              disabled={isPending}
              placeholder="Bengaluru"
            />
            {fieldErrors.city ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.city}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="add-prop-state">
              State <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="add-prop-state"
              name="state"
              required
              maxLength={120}
              disabled={isPending}
              placeholder="Karnataka"
            />
            {fieldErrors.state ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.state}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="add-prop-pin">
              PIN Code (6-Digit) <span className="text-[#DC2626]">*</span>
            </Label>
            <Input
              id="add-prop-pin"
              name="postalCode"
              required
              inputMode="numeric"
              maxLength={6}
              disabled={isPending}
              placeholder="560038"
              className="font-mono"
            />
            {fieldErrors.postalCode ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.postalCode}</p>
            ) : null}
          </div>
        </div>

        {!state?.ok && state?.message ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{state.message}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={handleClose}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Adding Property...' : 'Add Property'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface UpdateBusinessStatusModalProps {
  open: boolean;
  onClose: () => void;
  businessId: string;
  businessName: string;
  currentStatus: BusinessStatus;
  hasVerifiedOwner: boolean;
  onSuccess?: (message: string) => void;
}

export function UpdateBusinessStatusModal({
  open,
  onClose,
  businessId,
  businessName,
  currentStatus,
  hasVerifiedOwner,
  onSuccess,
}: UpdateBusinessStatusModalProps) {
  const router = useRouter();
  const defaultNext: 'active' | 'suspended' | 'archived' =
    currentStatus === 'suspended' && hasVerifiedOwner
      ? 'active'
      : currentStatus === 'active'
        ? 'suspended'
        : 'archived';

  const [newStatus, setNewStatus] = useState<'active' | 'suspended' | 'archived'>(
    defaultNext,
  );
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleClose = () => {
    if (isPending) return;
    setReason('');
    setConfirmed(false);
    setError(null);
    onClose();
  };

  const handleConfirm = () => {
    if (!confirmed) {
      setError('Confirm the business status change before submitting.');
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await updateBusinessStatusAction({
        businessId,
        newStatus,
        reason,
        confirmed: true,
      });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setReason('');
      setConfirmed(false);
      router.refresh();
      onSuccess?.(result.message);
      onClose();
    });
  };

  const isDestructive = newStatus === 'suspended' || newStatus === 'archived';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      title="Update Business Status"
      description={`${businessName} · Current status: ${currentStatus.replaceAll('_', ' ')}`}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="business-status-select">Target Business Status</Label>
          <select
            id="business-status-select"
            value={newStatus}
            disabled={isPending}
            onChange={(event) => {
              setNewStatus(
                event.target.value as 'active' | 'suspended' | 'archived',
              );
              setError(null);
            }}
            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-[#0F5C63]"
          >
            <option value="active" disabled={!hasVerifiedOwner}>
              Active {!hasVerifiedOwner ? '(Requires verified owner)' : ''}
            </option>
            <option value="suspended">Suspended (Blocks mobile access)</option>
            <option value="archived">Archived (Blocks mobile access)</option>
          </select>
          {!hasVerifiedOwner ? (
            <p className="text-xs text-slate-500">
              Unclaimed businesses cannot be set to active until an owner
              verifies via mobile OTP and claims the business.
            </p>
          ) : null}
        </div>

        {isDestructive ? (
          <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-slate-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <p>
              Marking this business <span className="font-mono">{newStatus}</span>{' '}
              immediately blocks owner and warden access in the entitlement
              policy. Existing records remain preserved and audited.
            </p>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="status-change-reason">
            Audit Reason {isDestructive ? '(Required)' : '(Optional)'}
          </Label>
          <textarea
            id="status-change-reason"
            rows={2}
            maxLength={500}
            value={reason}
            disabled={isPending}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Record the administrative reason for the immutable audit trail"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#0F5C63] disabled:bg-slate-50"
          />
        </div>

        <label className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={isPending}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0F5C63]"
          />
          <span>
            I confirm updating this business status to{' '}
            <span className="font-mono font-medium">{newStatus}</span>.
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
            Cancel
          </Button>
          <Button
            type="button"
            variant={isDestructive ? 'destructive' : 'default'}
            disabled={isPending || !confirmed}
            onClick={handleConfirm}
          >
            {isPending ? 'Updating...' : 'Confirm Status Update'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
