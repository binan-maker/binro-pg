import { Surface } from '@/components/ui/surface';

export default function SubscriptionDetailLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading subscription details">
      <div className="h-16 animate-pulse rounded-md bg-slate-200/70" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Surface className="h-56 animate-pulse p-5" />
        <Surface className="h-56 animate-pulse p-5" />
      </div>
      <Surface className="h-60 animate-pulse p-5" />
    </div>
  );
}
