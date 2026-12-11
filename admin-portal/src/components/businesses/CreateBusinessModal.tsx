'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

import { createBusinessWithOwnerAction } from '@/app/actions/businesses';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import type {
  CreateBusinessWithOwnerResult,
  MutationActionResult,
} from '@/types/admin';

interface CreateBusinessModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateBusinessModal({
  open,
  onClose,
}: CreateBusinessModalProps) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [acknowledgedResult, setAcknowledgedResult] = useState(false);

  const [state, formAction, isPending] = useActionState<
    MutationActionResult<CreateBusinessWithOwnerResult> | null,
    FormData
  >(createBusinessWithOwnerAction, null);

  useEffect(() => {
    if (state?.ok) {
      router.refresh();
    }
  }, [state, router]);

  const handleClose = () => {
    if (isPending) return;
    setAcknowledgedResult(true);
    setFormKey((k) => k + 1);
    onClose();
  };

  const showSuccessPanel = Boolean(state?.ok && !acknowledgedResult);
  const fieldErrors = !state?.ok ? (state?.fieldErrors ?? {}) : {};

  return (
    <Modal
      open={open}
      onClose={handleClose}
      busy={isPending}
      maxWidthClassName="max-w-2xl"
      title="Create Business & Pending Owner"
      description="Register a new PG business, its initial property, and a pending owner onboarding record."
    >
      {showSuccessPanel && state?.data ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-900">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-[#16A34A]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold text-[#16A34A]">
                Business and pending owner onboarding created
              </p>
              <p className="text-xs text-slate-700">
                Pending owner phone{' '}
                <span className="font-mono font-medium">
                  {state.data.pending_phone_e164}
                </span>{' '}
                is now queued at status{' '}
                <span className="font-mono">{state.data.onboarding_status}</span>.
                The owner still needs to sign in via mobile OTP and claim this
                business.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <Button type="button" variant="outline" onClick={handleClose}>
              Done
            </Button>
            <Link
              href={`/businesses/${state.data.business_id}`}
              onClick={handleClose}
              className="inline-flex h-10 items-center justify-center rounded-md bg-[#0F5C63] px-4 text-sm font-medium text-white hover:bg-[#0C4A50]"
            >
              Open Business Detail
            </Link>
          </div>
        </div>
      ) : (
        <form
          key={formKey}
          action={(formData) => {
            setAcknowledgedResult(false);
            formAction(formData);
          }}
          className="space-y-5"
        >
          <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C63]"
              aria-hidden="true"
            />
            <div className="space-y-1 leading-relaxed">
              <p>
                This creates an administrative onboarding record only—not a
                verified Supabase Auth owner account. Ownership activates only
                after the owner verifies their mobile number via OTP and claims
                the business.
              </p>
              <p className="text-slate-500">
                Initial warden assignment during creation is deferred because no
                authorized warden directory lookup RPC exists yet.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-business-name">
                Business Name <span className="text-[#DC2626]">*</span>
              </Label>
              <Input
                id="create-business-name"
                name="businessName"
                required
                maxLength={140}
                disabled={isPending}
                placeholder="Sri Sai Residency"
              />
              {fieldErrors.businessName ? (
                <p className="text-xs text-[#DC2626]">
                  {fieldErrors.businessName}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-legal-name">Legal Name (Optional)</Label>
              <Input
                id="create-legal-name"
                name="legalName"
                maxLength={200}
                disabled={isPending}
                placeholder="Sri Sai Hospitality Pvt Ltd"
              />
              {fieldErrors.legalName ? (
                <p className="text-xs text-[#DC2626]">
                  {fieldErrors.legalName}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-owner-name">
                Pending Owner Display Name (Optional)
              </Label>
              <Input
                id="create-owner-name"
                name="pendingOwnerName"
                maxLength={120}
                disabled={isPending}
                placeholder="Ramesh Kumar"
              />
              {fieldErrors.pendingOwnerName ? (
                <p className="text-xs text-[#DC2626]">
                  {fieldErrors.pendingOwnerName}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-owner-phone">
                Owner Indian Mobile (+91) <span className="text-[#DC2626]">*</span>
              </Label>
              <Input
                id="create-owner-phone"
                name="pendingOwnerPhone"
                type="tel"
                required
                maxLength={20}
                disabled={isPending}
                placeholder="+91 98765 43210"
              />
              {fieldErrors.pendingOwnerPhone ? (
                <p className="text-xs text-[#DC2626]">
                  {fieldErrors.pendingOwnerPhone}
                </p>
              ) : null}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Initial Property Details
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="create-property-name">
                  Property Name <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="create-property-name"
                  name="propertyName"
                  required
                  maxLength={120}
                  disabled={isPending}
                  placeholder="Sri Sai Mens PG - Koramangala"
                />
                {fieldErrors.propertyName ? (
                  <p className="text-xs text-[#DC2626]">
                    {fieldErrors.propertyName}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="create-address-line">
                  Address Line <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="create-address-line"
                  name="addressLine"
                  required
                  maxLength={240}
                  disabled={isPending}
                  placeholder="14, 4th Cross, 6th Block"
                />
                {fieldErrors.addressLine ? (
                  <p className="text-xs text-[#DC2626]">
                    {fieldErrors.addressLine}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-locality">Locality (Optional)</Label>
                <Input
                  id="create-locality"
                  name="locality"
                  maxLength={120}
                  disabled={isPending}
                  placeholder="Koramangala"
                />
                {fieldErrors.locality ? (
                  <p className="text-xs text-[#DC2626]">
                    {fieldErrors.locality}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-city">
                  City <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="create-city"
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
                <Label htmlFor="create-state">
                  State <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="create-state"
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
                <Label htmlFor="create-postal-code">
                  PIN Code (6-Digit) <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="create-postal-code"
                  name="postalCode"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  disabled={isPending}
                  placeholder="560095"
                  className="font-mono"
                />
                {fieldErrors.postalCode ? (
                  <p className="text-xs text-[#DC2626]">
                    {fieldErrors.postalCode}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-notes">Internal Notes (Optional)</Label>
            <textarea
              id="create-notes"
              name="notes"
              rows={2}
              maxLength={1000}
              disabled={isPending}
              placeholder="Internal onboarding notes (not visible as verified owner data)"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#0F5C63] focus-visible:border-[#0F5C63] disabled:bg-slate-50"
            />
            {fieldErrors.notes ? (
              <p className="text-xs text-[#DC2626]">{fieldErrors.notes}</p>
            ) : null}
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                name="authorizedContactEntry"
                required
                disabled={isPending}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0F5C63]"
              />
              <span>
                I confirm that I have authorization to record this owner’s mobile
                number and onboarding details for BinRo PG platform setup.
              </span>
            </label>
            {fieldErrors.authorizedContactEntry ? (
              <p className="mt-1.5 text-xs text-[#DC2626]">
                {fieldErrors.authorizedContactEntry}
              </p>
            ) : null}
          </div>

          {!state?.ok && state?.message ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-[#DC2626]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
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
              {isPending ? 'Creating Business...' : 'Create Business & Owner'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
