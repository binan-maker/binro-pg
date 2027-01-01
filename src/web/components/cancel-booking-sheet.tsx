import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { BookingRecord } from '@/types/bookings';

import { SheetModal } from './sheet-modal';

type CancelBookingSheetProps = {
  open: boolean;
  booking: BookingRecord | null;
  onKeep: () => void;
  onConfirmCancel: (reason: string | undefined) => void;
};

export function CancelBookingSheet({
  open,
  booking,
  onKeep,
  onConfirmCancel,
}: CancelBookingSheetProps) {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  }, [open, booking?.id]);

  const handleKeep = () => {
    if (submittingRef.current) return;
    onKeep();
  };

  const handleConfirm = () => {
    if (!booking || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    onConfirmCancel(reason.trim() || undefined);
  };

  return (
    <SheetModal open={open && booking !== null} onClose={handleKeep} ariaLabel="Cancel Booking">
      <div className="flex items-center justify-between gap-3 pb-3">
        <h2 className="text-[18px] font-semibold leading-6 text-[#111827]">Cancel Booking</h2>
        <button
          type="button"
          onClick={handleKeep}
          aria-label="Close Cancel Booking sheet"
          className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827] text-[#111827] transition hover:bg-white/70">
          <X className="h-4 w-4" strokeWidth={2.2} />
        </button>
      </div>

      <p className="mb-4 text-[14px] leading-5 text-[#475569]">
        {booking
          ? `Cancelling ${booking.fullName}’s booking for Room ${booking.roomNumber} will release any bed reservation. The booking record and history will be preserved.`
          : 'This booking will be cancelled and any bed reservation will be released.'}
      </p>

      <div className="mb-6 flex flex-col gap-2">
        <label htmlFor="cancel-booking-reason" className="text-[13px] font-semibold text-[#111827]">
          Cancellation Reason (optional)
        </label>
        <textarea
          id="cancel-booking-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Enter a reason for cancelling"
          rows={3}
          maxLength={240}
          className="w-full resize-none rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-3 text-[14.5px] leading-5 text-[#111827] placeholder:text-[#64748B] focus:border-[#2563EB] focus:outline-none"
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleKeep}
          disabled={isSubmitting}
          className="flex-1 min-h-[48px] cursor-pointer rounded-xl border border-[#CFE0FC] bg-white px-3 text-[14.5px] font-semibold text-[#2563EB] transition hover:bg-[#EAF2FF] disabled:opacity-60">
          Keep Booking
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={isSubmitting}
          className="flex-[1.35] min-h-[48px] cursor-pointer rounded-xl bg-[#E5484D] px-3 text-[14.5px] font-semibold text-white transition hover:bg-[#C81E2C] disabled:opacity-65">
          {isSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
        </button>
      </div>
    </SheetModal>
  );
}
