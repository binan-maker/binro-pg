import { Skeleton, Surface } from '@/components/ui/surface';

export default function TenantsLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading tenants">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Skeleton className="h-6 w-28" />
      </div>

      <Surface className="p-4">
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
            <Skeleton className="h-10 w-full max-w-md" />
            <Skeleton className="h-10 w-80" />
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 sm:flex-row">
            <Skeleton className="h-9 w-56" />
            <Skeleton className="h-9 w-72" />
          </div>
        </div>
      </Surface>

      <Surface className="divide-y divide-slate-200">
        <div className="px-5 py-3">
          <Skeleton className="h-4 w-44" />
        </div>
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="grid grid-cols-6 gap-4 px-5 py-4">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-20" />
          </div>
        ))}
      </Surface>
    </div>
  );
}
