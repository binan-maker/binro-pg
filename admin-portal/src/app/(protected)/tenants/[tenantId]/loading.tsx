import { Skeleton, Surface } from '@/components/ui/surface';

export default function TenantDetailLoading() {
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading tenant details"
    >
      <div className="flex items-start justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-3 w-72" />
        </div>
        <Skeleton className="h-6 w-28" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((card) => (
          <Surface key={card} className="p-5 space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-5/6" />
          </Surface>
        ))}
      </div>

      <Surface className="p-5 space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </Surface>

      <Surface className="p-5 space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-12 w-full" />
      </Surface>
    </div>
  );
}
