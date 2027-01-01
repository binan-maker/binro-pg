import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

type SheetModalProps = {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: ReactNode;
  maxHeightClass?: string;
  transitionStyle?: 'slide' | 'fade';
};

const FADE_CLOSE_DURATION_MS = 180;

/**
 * Universal BinRo bottom-sheet shell matching SheetOverlayModal:
 * - Soft slate scrim backdrop
 * - Rounded top corners (28px)
 * - Centered BinRo blue drag handle (#2563EB)
 */
export function SheetModal({
  open,
  onClose,
  ariaLabel,
  children,
  maxHeightClass = 'max-h-[88vh]',
  transitionStyle = 'slide',
}: SheetModalProps) {
  const isFade = transitionStyle === 'fade';
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!isFade) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, FADE_CLOSE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [open, isFade]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!mounted) return null;

  const isClosing = isFade && !open;
  const backdropAnim = isClosing ? 'animate-fade-out' : 'animate-fade-in';
  const sheetAnim = isFade
    ? isClosing
      ? 'animate-filter-sheet-out'
      : 'animate-filter-sheet-in'
    : 'animate-sheet-up';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 ${backdropAnim} ${
        isClosing ? 'pointer-events-none' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={isClosing ? undefined : onClose}>
      <div
        className={`relative w-full max-w-[440px] ${maxHeightClass} binro-sheet-bg rounded-t-[28px] px-5 pt-3.5 pb-6 shadow-2xl overflow-y-auto no-scrollbar ${sheetAnim}`}
        onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-[72px] rounded-full bg-[#2563EB]" />
        {children}
      </div>
    </div>
  );
}
