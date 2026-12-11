import { Surface } from '@/components/ui/surface';

export default function SubscriptionPlansLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading subscription plans">
      <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <Surface key={idx} className="h-64 animate-pulse p-5">
            <div className="h-5 w-40 rounded bg-slate-200" />
            <div className="mt-4 h-8 w-28 rounded bg-slate-200" />
          </Surface>
        ))}
      </div>
    </div>
  );
}
