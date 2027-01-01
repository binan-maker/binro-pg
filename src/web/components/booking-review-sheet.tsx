import { Building2, CheckCircle2, MessageCircle, Phone, X, XCircle } from 'lucide-react';

import { formatInrAmount } from '@/lib/room-form';
import type { BookingRecord } from '@/types/bookings';
import { formatShortDate } from '@/utils/finance';

import { Avatar } from './avatar';
import { SheetModal } from './sheet-modal';

type BookingReviewSheetProps = {
  open: boolean;
  booking: BookingRecord | null;
  propertyName: string;
  onClose: () => void;
  onAccept: (booking: BookingRecord) => void;
  onRequestCancel: (booking: BookingRecord) => void;
  onEdit: (booking: BookingRecord) => void;
  onViewTenant: (tenantId: string) => void;
};

export function BookingReviewSheet({
  open,
  booking,
  propertyName,
  onClose,
  onAccept,
  onRequestCancel,
  onEdit,
  onViewTenant,
}: BookingReviewSheetProps) {
  const isMovedIn = Boolean(booking?.linkedTenantId);
  const isPending = booking?.status === 'pending' && !isMovedIn;
  const isAccepted = booking?.status === 'accepted' && !isMovedIn;
  const isCancelled = booking?.status === 'cancelled';

  const rentLabel =
    booking?.expectedRentAmount !== undefined
      ? formatInrAmount(booking.expectedRentAmount)
      : 'Not set';
  const depositLabel =
    booking?.expectedDepositAmount !== undefined
      ? formatInrAmount(booking.expectedDepositAmount)
      : 'Not set';

  const dialHref = booking?.phone ? `tel:${booking.phone.replace(/[^\d+]/g, '')}` : '';
  const waDigits = booking
    ? `${booking.phoneCountryCode || '+91'}${booking.phoneNumber || ''}`.replace(/\D/g, '')
    : '';

  return (
    <SheetModal open={open && booking !== null} onClose={onClose} ariaLabel="Review Booking">
      <button
        type="button"
        onClick={onClose}
        aria-label="Close booking review"
        className="absolute right-5 top-6 flex h-[30px] w-[30px] items-center justify-center rounded-full border-[1.5px] border-[#111827] text-[#111827] transition hover:bg-white/70 active:scale-95 cursor-pointer">
        <X className="h-4 w-4" strokeWidth={2.2} />
      </button>

      {booking ? (
        <div className="pt-3 pb-1">
          {/* Guest Identity */}
          <div className="mb-5 flex flex-col items-center gap-2">
            <Avatar name={booking.fullName} size={76} className="shadow-sm ring-4 ring-white" />
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2 px-6">
              <h2 className="text-center text-[18px] font-semibold leading-6 text-[#111827]">
                {booking.fullName}
              </h2>
              {dialHref ? (
                <a
                  href={dialHref}
                  aria-label={`Call ${booking.fullName}`}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#2563EB] transition hover:bg-[#EAF2FF]">
                  <Phone className="h-[18px] w-[18px]" strokeWidth={2.1} />
                </a>
              ) : null}
              {waDigits ? (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Message ${booking.fullName} on WhatsApp`}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-white transition hover:opacity-90">
                  <MessageCircle className="h-4 w-4 fill-current" strokeWidth={1.6} />
                </a>
              ) : null}
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[13.5px] font-medium text-[#475569]">
              <Building2 className="h-4 w-4 text-[#2563EB]" strokeWidth={1.9} />
              <span>{propertyName}</span>
            </div>
          </div>

          {/* White Summary Card */}
          <div className="mb-5 rounded-2xl border border-[#E5E7EB] bg-white px-[18px] py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <SummaryRow label="Room Number" value={booking.roomNumber} />
            <SummaryRow label="Joining in" value={formatShortDate(booking.expectedMoveInDate)} />
            <SummaryRow label="Rent Amount" value={rentLabel} />
            <SummaryRow label="Security Deposit" value={depositLabel} />
            <SummaryRow label="Booking Date" value={formatShortDate(booking.bookingDate)} />
            {isCancelled && booking.cancelReason ? (
              <SummaryRow
                label="Reason"
                value={booking.cancelReason}
                valueClassName="text-[#C81E2C]"
              />
            ) : null}
          </div>

          {/* Action Buttons */}
          {isPending || isAccepted ? (
            <>
              <div className="mb-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => onRequestCancel(booking)}
                  className="inline-flex min-h-[44px] min-w-[112px] cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-[#2563EB] bg-white px-[18px] text-[14px] font-semibold text-[#2563EB] transition hover:bg-[#EAF2FF] active:scale-[0.98]">
                  <XCircle className="h-[17px] w-[17px]" strokeWidth={2} />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAccept(booking)}
                  className="inline-flex min-h-[44px] min-w-[112px] cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-[#2563EB] px-[18px] text-[14px] font-semibold text-white transition hover:bg-[#1D4ED8] active:scale-[0.98]">
                  <CheckCircle2 className="h-[17px] w-[17px]" strokeWidth={2.1} />
                  <span>{isPending ? 'Accept' : 'Move In'}</span>
                </button>
              </div>

              {isPending ? (
                <button
                  type="button"
                  onClick={() => onEdit(booking)}
                  className="w-full min-h-[50px] cursor-pointer rounded-xl bg-[#1E242B] text-[15px] font-semibold text-white transition hover:bg-[#11161B] active:scale-[0.99]">
                  Edit Booking
                </button>
              ) : null}
            </>
          ) : null}

          {isMovedIn && booking.linkedTenantId ? (
            <div className="flex flex-col gap-3">
              <p className="rounded-xl bg-[#E8F7F0] px-3.5 py-2.5 text-center text-[13.5px] font-medium text-[#0F7A4D]">
                This booking has moved in as an active tenant.
              </p>
              <button
                type="button"
                onClick={() => onViewTenant(booking.linkedTenantId as string)}
                className="w-full min-h-[48px] cursor-pointer rounded-xl bg-[#2563EB] text-[15px] font-semibold text-white transition hover:bg-[#1D4ED8]">
                View Tenant Profile
              </button>
            </div>
          ) : null}

          {isCancelled ? (
            <p className="rounded-xl bg-[#FDECEC] px-3.5 py-2.5 text-center text-[13.5px] font-medium text-[#C81E2C]">
              This booking was cancelled. Its record and history are preserved.
            </p>
          ) : null}
        </div>
      ) : null}
    </SheetModal>
  );
}

function SummaryRow({
  label,
  value,
  valueClassName = 'text-[#475569]',
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-[14px]">
      <span className="font-medium text-[#111827]">{label}</span>
      <span className={`text-right font-medium tabular-nums ${valueClassName}`}>{value}</span>
    </div>
  );
}
