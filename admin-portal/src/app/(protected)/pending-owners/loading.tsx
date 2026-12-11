import { Skeleton, Surface } from '@/components/ui/surface';

export default function PendingOwnersLoading() {
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading pending owner registrations"
    >
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-10 w-44" />
      </div>

      <Surface className="p-4">
        <Skeleton className="h-10 w-full" />
      </Surface>

      <Surface className="p-4 space-y-3">
        <Skeleton className="h-10 w-full max-w-md" />
        <Skeleton className="h-9 w-full" />
      </Surface>

      <Surface className="divide-y divide-slate-200">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="grid grid-cols-5 gap-4 px-5 py-4">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-8 w-24" />
          </div>
        ))}
      </Surface>
    </div>
  );
}
