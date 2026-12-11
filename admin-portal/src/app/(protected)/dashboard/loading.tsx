import { Skeleton, Surface } from '@/components/ui/surface';

export default function DashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-8 w-24" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Surface className="p-5 space-y-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-9 w-20" />
        </Surface>
        <Surface className="p-5 space-y-3">
          <Skeleton className="h-5 w-52" />
          <Skeleton className="h-9 w-20" />
        </Surface>
      </div>

      <Surface className="p-5 space-y-4">
        <Skeleton className="h-5 w-44" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      </Surface>

      <Surface className="p-5 space-y-4">
        <Skeleton className="h-5 w-52" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      </Surface>
    </div>
  );
}
