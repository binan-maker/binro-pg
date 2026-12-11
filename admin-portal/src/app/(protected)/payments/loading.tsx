import { Surface } from '@/components/ui/surface';

export default function PaymentsLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading subscription payments">
      <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
      <Surface className="h-16 animate-pulse p-4" />
      <Surface className="h-80 animate-pulse p-5" />
    </div>
  );
}
